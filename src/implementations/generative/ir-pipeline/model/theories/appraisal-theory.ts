import { z } from 'zod'
import type { 内容模型 } from '../ir/content-model.js'
import type { 命题提及, 话语计划 } from '../ir/discourse-plan.js'
import type { 交际语境, 礼貌策略注解, 言语行为注解, 评价策略注解 } from '../ir/ir.js'
import type { 风格参数配置 } from '../runtime/config.js'
import { 语言学理论, type 模型调用器 } from './theory-types.js'

export type 评价理论输入 = Readonly<{
  语境: 交际语境
  内容: 内容模型
  话语: 话语计划
  礼貌策略: ReadonlyMap<命题提及, 礼貌策略注解>
  言语行为: ReadonlyMap<命题提及, 言语行为注解>
}>
export type 评价理论配置 = Readonly<{ 风格: 风格参数配置; 模型: 模型调用器; 额外禁用词?: readonly string[] }>
export type 评价理论产出 = Readonly<{ 评价策略: ReadonlyMap<命题提及, 评价策略注解> }>
export type 评价策略决策项 = Readonly<{
  提及: 命题提及
  态度类型: 评价策略注解['态度类型']
  级差力度: 评价策略注解['级差力度']
  修饰方式: 评价策略注解['修饰方式']
  目标修饰词: string | null
}>

let 默认空洞修饰词: readonly string[] = ['稳', '很稳', '稳稳地', '静静地', '淡淡地', '深深地', '缓缓地']

let 评价决策Schema = z
  .object({
    提及决策: z
      .array(
        z
          .object({
            提及key: z.string().trim().min(1),
            态度类型: z.enum(['无显性评价', '情感', '评判', '鉴赏']),
            级差力度: z.enum(['低', '中', '高']),
            修饰方式: z.enum(['零修饰白描', '动词内化方式', '具象感官修饰']),
            目标修饰词: z.string().trim().min(1).nullable(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 评价与级差理论基于 Martin & White (2005) 评价理论与 Hovy (1988) 方式词化策略，
 * 用于调控命题表达中的主观态度、级差力度与修饰词选择（替代“稳”等泛化塑料副词）。
 * 它内部封装了目标风格参数、模型调用器与空洞修饰词禁用表。
 * 对外能够结合礼貌策略与言语行为产出经过修饰一致性与禁用词校验的评价策略映射。
 */
export class 评价与级差理论 extends 语言学理论<评价理论输入, 评价理论产出> {
  /**
   * 依据结构化决策构造评价策略映射，严格守住修饰一致性与禁用词约束：
   * 1. 零修饰白描或动词内化方式下不得附带额外目标修饰词；
   * 2. 具象感官修饰必须给出具体修饰词且不得命中空洞修饰词黑名单。
   */
  public static 从决策构造表(
    话语: 话语计划,
    决策列表: readonly 评价策略决策项[],
    禁用词表: readonly string[] = 默认空洞修饰词,
  ): ReadonlyMap<命题提及, 评价策略注解> {
    let 禁用集合 = new Set(禁用词表)
    let 策略表 = new Map<命题提及, 评价策略注解>()
    for (let 项 of 决策列表) {
      if (策略表.has(项.提及)) throw new Error(`重复的评价策略决策：${项.提及.key}`)
      if (项.修饰方式 === '零修饰白描' && 项.目标修饰词 !== null) {
        throw new Error(`提及 ${项.提及.key} 选择零修饰白描时不得设置目标修饰词`)
      }
      if (项.修饰方式 === '动词内化方式' && 项.目标修饰词 !== null) {
        throw new Error(`提及 ${项.提及.key} 选择动词内化方式时应通过谓词词化表达，不得设置目标修饰词`)
      }
      if (项.修饰方式 === '具象感官修饰') {
        if (项.目标修饰词 === null) {
          throw new Error(`提及 ${项.提及.key} 选择具象感官修饰时必须提供具体目标修饰词`)
        }
        for (let 禁用词 of 禁用集合) {
          if (项.目标修饰词.includes(禁用词)) {
            throw new Error(`提及 ${项.提及.key} 的目标修饰词「${项.目标修饰词}」包含空洞套词「${禁用词}」`)
          }
        }
      }
      策略表.set(项.提及, {
        态度类型: 项.态度类型,
        级差力度: 项.级差力度,
        修饰方式: 项.修饰方式,
        目标修饰词: 项.目标修饰词,
        禁用空洞修饰词: [...禁用词表],
      })
    }
    for (let 提及 of 话语.获得提及列表()) {
      if (策略表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的评价策略决策`)
    }
    return 策略表
  }
  public readonly 名称 = '评价与级差理论'
  private readonly 风格: 风格参数配置
  private readonly 模型: 模型调用器
  private readonly 禁用词表: readonly string[]

  public constructor(配置: 评价理论配置) {
    super()
    this.风格 = 配置.风格
    this.模型 = 配置.模型
    let 合并禁用词 = new Set<string>(默认空洞修饰词)
    for (let 词 of 配置.额外禁用词 ?? []) {
      let 清理 = 词.trim()
      if (清理 !== '') 合并禁用词.add(清理)
    }
    this.禁用词表 = Object.freeze([...合并禁用词])
  }

  public async 应用(ir: 评价理论输入): Promise<评价理论产出> {
    let 上游约束 = ir.话语
      .获得提及列表()
      .map((提及) => ({ 提及key: 提及.key, 礼貌策略: ir.礼貌策略.get(提及), 言语行为: ir.言语行为.get(提及) }))
    let 提示 = [
      `目标风格：${JSON.stringify(this.风格)}`,
      `交际语境：${JSON.stringify(ir.语境)}`,
      `内容：${JSON.stringify(ir.内容.导出快照())}`,
      `话语计划：${JSON.stringify(ir.话语.导出快照())}`,
      `上游礼貌与言语行为约束：${JSON.stringify(上游约束)}`,
      `严禁使用的空洞修饰词：${JSON.stringify(this.禁用词表)}`,
      '依据 Martin & White 评价理论，为每个提及key选择态度类型、级差力度与修饰方式：',
      '- 「零修饰白描」：直接客观陈述或动作白描，不加形容词/副词修饰，目标修饰词填 null；',
      '- 「动词内化方式」：把方式感融进后续谓词选词（如用“压/覆/攥”替代“落/拿”+副词），目标修饰词填 null；',
      '- 「具象感官修饰」：仅在确有具体感官质感时填写具体修饰词（如冷、湿、沉、细碎），严禁使用空洞修饰词表中的词。',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(评价决策Schema))}`,
    ].join('\n')

    let 评价策略 = await this.模型.调用JSON(
      '评价与级差决策',
      '你是评价理论与修辞修饰决策器，只输出每次提及的态度、级差与修饰方式。',
      提示,
      评价决策Schema.transform((响应) =>
        评价与级差理论.从决策构造表(
          ir.话语,
          响应.提及决策.map(
            (项): 评价策略决策项 => ({
              提及: ir.话语.获得提及(项.提及key),
              态度类型: 项.态度类型,
              级差力度: 项.级差力度,
              修饰方式: 项.修饰方式,
              目标修饰词: 项.目标修饰词,
            }),
          ),
          this.禁用词表,
        ),
      ),
    )
    return { 评价策略 }
  }
}

import { z } from 'zod'
import type { 内容模型 } from '../ir/content-model.js'
import type { 命题提及, 话语计划 } from '../ir/discourse-plan.js'
import type { 全局人设假设, 礼貌策略注解, 言语行为注解, 评价策略注解, 语域注解 } from '../ir/ir.js'
import type { 人设参数配置 } from '../runtime/config.js'
import { 语言学理论, type 模型调用器 } from './type/theory-types.js'

export type 评价理论输入 = Readonly<{
  人设: 全局人设假设
  语域: 语域注解
  内容: 内容模型
  话语: 话语计划
  礼貌策略: ReadonlyMap<命题提及, 礼貌策略注解>
  言语行为: ReadonlyMap<命题提及, 言语行为注解>
}>
export type 评价理论配置 = Readonly<{ 人设: 人设参数配置; 模型: 模型调用器; 参数?: 评价理论参数 | undefined }>
export type 评价理论产出 = Readonly<{ 评价策略: ReadonlyMap<命题提及, 评价策略注解> }>
export type 评价策略决策项 = Readonly<{
  提及: 命题提及
  态度类型: 评价策略注解['态度类型']
  介入方式: 评价策略注解['介入方式']
  级差力度: 评价策略注解['级差力度']
  修饰方式: 评价策略注解['修饰方式']
  目标修饰词: string | null
}>

export let 评价理论参数Schema = z
  .object({
    默认介入倾向: z
      .enum(['独白断言', '留白试探', '自我改口', '混合切换'])
      .optional()
      .describe('默认的对话介入立场倾向'),
    修饰克制度: z
      .enum(['极简白描', '动词内化为主', '允许感官修饰'])
      .optional()
      .describe('修饰语与形容词使用的克制程度'),
    评价密度: z.enum(['低', '中', '高']).optional().describe('主观情感/评判在文中出现的整体密度'),
  })
  .strict()

export type 评价理论参数 = z.infer<typeof 评价理论参数Schema>

let 评价决策Schema = z
  .object({
    提及决策: z
      .array(
        z
          .object({
            提及key: z.string().trim().min(1),
            态度类型: z.enum(['无显性评价', '情感', '评判', '鉴赏']),
            介入方式: z.enum(['独白断言', '留白试探', '自我改口']),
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
 * 用于调控命题表达中的态度类型、介入立场、级差力度与修饰方式。
 * 它内部封装了人设参数、介入与修饰克制度参数以及模型调用器。
 * 对外能够结合礼貌策略与言语行为产出经过修饰一致性校验的评价策略映射。
 */
export class 评价与级差理论 extends 语言学理论<评价理论输入, 评价理论产出> {
  public static readonly 参数Schema = 评价理论参数Schema
  /**
   * 依据结构化决策构造评价策略映射，严格守住修饰方式与目标修饰词的一致性：
   * 1. 零修饰白描或动词内化方式下不得附带额外目标修饰词；
   * 2. 具象感官修饰必须提供具体的目标修饰词。
   */
  public static 从决策构造表(话语: 话语计划, 决策列表: readonly 评价策略决策项[]): ReadonlyMap<命题提及, 评价策略注解> {
    let 策略表 = new Map<命题提及, 评价策略注解>()
    for (let 项 of 决策列表) {
      if (策略表.has(项.提及)) throw new Error(`重复的评价策略决策：${项.提及.key}`)
      if (项.修饰方式 === '零修饰白描' && 项.目标修饰词 !== null) {
        throw new Error(`提及 ${项.提及.key} 选择零修饰白描时不得设置目标修饰词`)
      }
      if (项.修饰方式 === '动词内化方式' && 项.目标修饰词 !== null) {
        throw new Error(`提及 ${项.提及.key} 选择动词内化方式时应通过谓词词化表达，不得设置目标修饰词`)
      }
      if (项.修饰方式 === '具象感官修饰' && 项.目标修饰词 === null) {
        throw new Error(`提及 ${项.提及.key} 选择具象感官修饰时必须提供具体目标修饰词`)
      }
      策略表.set(项.提及, {
        态度类型: 项.态度类型,
        介入方式: 项.介入方式,
        级差力度: 项.级差力度,
        修饰方式: 项.修饰方式,
        目标修饰词: 项.目标修饰词,
      })
    }
    for (let 提及 of 话语.获得提及列表()) {
      if (策略表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的评价策略决策`)
    }
    return 策略表
  }
  public readonly 名称 = '评价与级差理论'
  private readonly 人设: 人设参数配置
  private readonly 参数: 评价理论参数
  private readonly 模型: 模型调用器

  public constructor(配置: 评价理论配置) {
    super()
    this.人设 = 配置.人设
    this.参数 = 评价理论参数Schema.parse(配置.参数 ?? {})
    this.模型 = 配置.模型
  }

  public async 应用(ir: 评价理论输入): Promise<评价理论产出> {
    let 上游约束 = ir.话语
      .获得提及列表()
      .map((提及) => ({ 提及key: 提及.key, 礼貌策略: ir.礼貌策略.get(提及), 言语行为: ir.言语行为.get(提及) }))
    let 提示 = [
      `说话人人设：${JSON.stringify(this.人设)}`,
      `评价与级差参数：${JSON.stringify(this.参数)}`,
      `交际语境：${JSON.stringify({ 人设: ir.人设, 语域: ir.语域 })}`,
      `内容：${JSON.stringify(ir.内容.导出快照())}`,
      `话语计划：${JSON.stringify(ir.话语.导出快照())}`,
      `上游礼貌与言语行为约束：${JSON.stringify(上游约束)}`,
      '依据 Martin & White 评价理论，为每个提及key选择态度类型、介入方式、级差力度与修饰方式：',
      '- 介入方式：「独白断言」（直接陈述）、「留白试探」（保留不确定或未定空间）、「自我改口」（呈现思维犹豫或自我修正）；',
      '- 修饰方式：「零修饰白描」（不加额外修饰词，目标修饰词填 null）、「动词内化方式」（由后续精准动词承载方式质感，目标修饰词填 null）、「具象感官修饰」（仅在确有可感知的物理或感官特征时填写具体修饰词）。',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(评价决策Schema))}`,
    ].join('\n')

    let 评价策略 = await this.模型.调用JSON(
      '评价与级差决策',
      '你是评价理论与修辞修饰决策器，只输出每次提及的态度、介入、级差与修饰方式。',
      提示,
      评价决策Schema.transform((响应) =>
        评价与级差理论.从决策构造表(
          ir.话语,
          响应.提及决策.map(
            (项): 评价策略决策项 => ({
              提及: ir.话语.获得提及(项.提及key),
              态度类型: 项.态度类型,
              介入方式: 项.介入方式,
              级差力度: 项.级差力度,
              修饰方式: 项.修饰方式,
              目标修饰词: 项.目标修饰词,
            }),
          ),
        ),
      ),
    )
    return { 评价策略 }
  }
}

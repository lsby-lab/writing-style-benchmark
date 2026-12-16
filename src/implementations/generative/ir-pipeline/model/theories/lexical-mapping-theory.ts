import { z } from 'zod'
import type { 内容模型, 话语实体 } from '../ir/content-model.js'
import type { 命题提及, 话语计划 } from '../ir/discourse-plan.js'
import type { 交际语境, 信息裁剪注解, 礼貌策略注解, 词汇映射注解 } from '../ir/ir.js'
import type { 风格参数配置 } from '../runtime/config.js'
import { 语言学理论, type 模型调用器 } from './theory-types.js'

export type 实体词替换项 = Readonly<{ 原概念: string; 目标词: string }>
export type 词汇映射决策项 = Readonly<{
  提及: 命题提及
  谓词目标词: string | null
  实体词替换: readonly 实体词替换项[]
}>

export type 词汇映射理论输入 = Readonly<{
  语境: 交际语境
  内容: 内容模型
  话语: 话语计划
  礼貌策略: ReadonlyMap<命题提及, 礼貌策略注解>
  信息裁剪: ReadonlyMap<命题提及, 信息裁剪注解>
}>
export type 词汇映射理论配置 = Readonly<{ 风格: 风格参数配置; 模型: 模型调用器 }>
export type 词汇映射理论产出 = Readonly<{ 词汇映射: ReadonlyMap<命题提及, 词汇映射注解> }>

let 词汇映射决策Schema = z
  .object({
    提及决策: z
      .array(
        z
          .object({
            提及key: z.string().trim().min(1),
            谓词目标词: z.string().trim().min(1).nullable(),
            实体词替换: z.array(
              z.object({ 原概念: z.string().trim().min(1), 目标词: z.string().trim().min(1) }).strict(),
            ),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 词汇映射理论依据语用约束将抽象谓词与概念原型映射为表层词汇。
 * 它内部封装了目标风格参数、模型调用器以及实体指代归属校验规则。
 * 对外能够结合礼貌策略与信息裁剪结果产出不破坏指代链的词汇映射表。
 */
export class 词汇映射理论 extends 语言学理论<词汇映射理论输入, 词汇映射理论产出> {
  /** 依据结构化决策构造词汇映射表，校验替换实体归属于当前命题且不重复。 */
  public static 从决策构造表(
    内容: 内容模型,
    话语: 话语计划,
    决策列表: readonly 词汇映射决策项[],
  ): ReadonlyMap<命题提及, 词汇映射注解> {
    let 映射表 = new Map<命题提及, 词汇映射注解>()
    for (let 项 of 决策列表) {
      if (映射表.has(项.提及)) throw new Error(`重复的词汇映射决策：${项.提及.key}`)
      let 论元实体 = Object.values(内容.获得命题语义(项.提及.命题).论元表)
      let 实体名称 = new Set(论元实体.map((实体) => 实体.概念原型))
      let 替换名称 = new Set<string>()
      for (let 替换 of 项.实体词替换) {
        if (实体名称.has(替换.原概念) === false || 替换名称.has(替换.原概念)) {
          throw new Error(`提及 ${项.提及.key} 有无效或重复的实体词替换`)
        }
        替换名称.add(替换.原概念)
      }
      let 实体目标词表 = new Map<话语实体, string>()
      for (let 实体 of 论元实体) {
        let 替换 = 项.实体词替换.find((值) => 值.原概念 === 实体.概念原型)
        if (替换 !== undefined) 实体目标词表.set(实体, 替换.目标词)
      }
      映射表.set(项.提及, { 谓词目标词: 项.谓词目标词, 实体目标词表 })
    }
    for (let 提及 of 话语.获得提及列表()) {
      if (映射表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的词汇映射决策`)
    }
    return 映射表
  }
  public readonly 名称 = '词汇映射理论'
  private readonly 风格: 风格参数配置
  private readonly 模型: 模型调用器

  public constructor(配置: 词汇映射理论配置) {
    super()
    this.风格 = 配置.风格
    this.模型 = 配置.模型
  }

  public async 应用(ir: 词汇映射理论输入): Promise<词汇映射理论产出> {
    let 上游约束 = ir.话语.获得提及列表().map((提及) => {
      let 裁剪 = ir.信息裁剪.get(提及)
      return {
        提及key: 提及.key,
        礼貌策略: ir.礼貌策略.get(提及),
        保留该提及: 裁剪?.保留该提及 ?? true,
        省略题元列表: 裁剪?.省略题元列表 ?? [],
      }
    })
    let 提示 = [
      `目标风格：${JSON.stringify(this.风格)}`,
      `交际语境：${JSON.stringify(ir.语境)}`,
      `内容：${JSON.stringify(ir.内容.导出快照())}`,
      `话语计划：${JSON.stringify(ir.话语.导出快照())}`,
      `上游礼貌与裁剪状态：${JSON.stringify(上游约束)}`,
      '为每个提及key选择契合风格的谓词目标词（不替换可填 null）及实体词替换。原概念须与命题论元中的概念原型一致。',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(词汇映射决策Schema))}`,
    ].join('\n')

    let 词汇映射 = await this.模型.调用JSON(
      '词汇映射决策',
      '你是词汇选择决策器，只输出每次提及的词汇映射。',
      提示,
      词汇映射决策Schema.transform((响应) =>
        词汇映射理论.从决策构造表(
          ir.内容,
          ir.话语,
          响应.提及决策.map(
            (项): 词汇映射决策项 => ({
              提及: ir.话语.获得提及(项.提及key),
              谓词目标词: 项.谓词目标词,
              实体词替换: 项.实体词替换,
            }),
          ),
        ),
      ),
    )
    return { 词汇映射 }
  }
}

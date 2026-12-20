import { z } from 'zod'
import type { 内容模型, 题元角色 } from '../ir/content-model.js'
import { 题元角色Schema } from '../ir/content-schema.js'
import type { 命题提及, 话语计划 } from '../ir/discourse-plan.js'
import type { 信息裁剪注解, 言语行为注解 } from '../ir/ir.js'
import type { 人设参数配置 } from '../runtime/config.js'
import { 语言学理论, type 模型调用器 } from './type/theory-types.js'

export type 信息裁剪理论输入 = Readonly<{
  内容: 内容模型
  话语: 话语计划
  言语行为: ReadonlyMap<命题提及, 言语行为注解>
}>
export type 信息裁剪理论配置 = Readonly<{ 人设: 人设参数配置; 模型: 模型调用器; 参数: 信息裁剪理论参数 }>
export type 信息裁剪理论产出 = Readonly<{ 信息裁剪: ReadonlyMap<命题提及, 信息裁剪注解> }>
export type 信息裁剪决策项 = Readonly<{
  提及: 命题提及
  保留该提及: boolean
  省略题元列表: readonly 题元角色[]
  并入目标提及key: string | null
}>

export let 信息裁剪理论参数Schema = z
  .object({
    省略倾向: z.enum(['尽量保留完整', '适度承前省略', '高度凝练留白']).describe('论元与冗余提及的省略力度'),
    句法合并倾向: z.enum(['独立成句', '适度合并', '紧凑复合']).describe('同片段内多条提及的句法合并程度'),
  })
  .strict()

export type 信息裁剪理论参数 = z.infer<typeof 信息裁剪理论参数Schema>

export let 信息裁剪决策Schema = z
  .object({
    提及决策: z
      .array(
        z
          .object({
            提及key: z.string().trim().min(1),
            保留该提及: z.boolean(),
            省略题元列表: z.array(题元角色Schema),
            并入目标提及key: z.string().trim().min(1).nullable(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 【NLG 阶段包装＋工程自创规则】「信息裁剪理论」为本项目自拟的工程命名（非固定学术专名），
 * 对应经典 NLG 中的句子聚合（Sentence Aggregation）与零形回指/论元省略机制，
 * 设计动机参考省力原则与关联理论。内部封装省略/合并参数与命题覆盖、无环合并等不变量校验，
 * 对外结合上游言语行为约束产出安全的信息裁剪映射表。
 */
export class 信息裁剪理论 extends 语言学理论<信息裁剪理论输入, 信息裁剪理论产出> {
  public static readonly 参数Schema = 信息裁剪理论参数Schema
  /**
   * 依据结构化决策构造信息裁剪表，并严格守住两项领域不变量：
   * 1. 省略题元必须属于原命题论元且不重复；
   * 2. 同片段合并不得成环、目标与自身均须保留，且内容中每条命题至少保留一次有效提及。
   */
  public static 从决策构造表(
    内容: 内容模型,
    话语: 话语计划,
    决策列表: readonly 信息裁剪决策项[],
  ): ReadonlyMap<命题提及, 信息裁剪注解> {
    let 裁剪表 = new Map<命题提及, 信息裁剪注解>()
    for (let 项 of 决策列表) {
      if (裁剪表.has(项.提及)) throw new Error(`重复的信息裁剪决策：${项.提及.key}`)
      let 论元表 = 内容.获得命题语义(项.提及.命题).论元表
      let 已省略 = new Set<题元角色>()
      for (let 角色 of 项.省略题元列表) {
        if (论元表[角色] === undefined || 已省略.has(角色)) {
          throw new Error(`提及 ${项.提及.key} 有无效或重复的省略题元`)
        }
        已省略.add(角色)
      }
      let 并入目标提及 = 项.并入目标提及key === null ? null : 话语.获得提及(项.并入目标提及key)
      裁剪表.set(项.提及, { 保留该提及: 项.保留该提及, 省略题元列表: [...项.省略题元列表], 并入目标提及 })
    }

    let 覆盖 = new Set<string>()
    for (let 提及 of 话语.获得提及列表()) {
      let 裁剪 = 裁剪表.get(提及)
      if (裁剪 === undefined) throw new Error(`缺少提及 ${提及.key} 的信息裁剪决策`)
      if (裁剪.保留该提及) 覆盖.add(提及.命题.key)
      let 已访问 = new Set<命题提及>([提及])
      let 当前 = 提及
      let 目标 = 裁剪.并入目标提及
      while (目标 !== null) {
        if (已访问.has(目标)) throw new Error(`提及 ${提及.key} 的合并形成环`)
        if (话语.获得所属片段(当前) !== 话语.获得所属片段(目标)) throw new Error('提及只能在同一片段内合并')
        let 目标裁剪 = 裁剪表.get(目标)
        if (目标裁剪 === undefined || 目标裁剪.保留该提及 === false) throw new Error('合并目标提及必须保留')
        if (裁剪.保留该提及 === false) throw new Error('合并的提及必须保留其内容')
        已访问.add(目标)
        当前 = 目标
        目标 = 目标裁剪.并入目标提及
      }
    }
    for (let 命题 of 内容.获得命题列表()) {
      if (覆盖.has(命题.key) === false) throw new Error(`裁剪导致命题 ${命题.key} 的全部提及丢失`)
    }
    return 裁剪表
  }
  public readonly 名称 = '信息裁剪理论'
  private readonly 人设: 人设参数配置
  private readonly 参数: 信息裁剪理论参数
  private readonly 模型: 模型调用器

  public constructor(配置: 信息裁剪理论配置) {
    super()
    this.人设 = 配置.人设
    this.参数 = 信息裁剪理论参数Schema.parse(配置.参数)
    this.模型 = 配置.模型
  }

  public async 应用(ir: 信息裁剪理论输入): Promise<信息裁剪理论产出> {
    let 命题出现次数 = new Map<string, number>()
    for (let 提及 of ir.话语.获得提及列表()) {
      命题出现次数.set(提及.命题.key, (命题出现次数.get(提及.命题.key) ?? 0) + 1)
    }
    let 预计算约束: Array<Record<string, unknown>> = []
    for (let 片段 of ir.话语.获得片段列表()) {
      let 片段前文实体 = new Set<string>()
      let 同片段提及keys = 片段.提及列表.map((项) => 项.key)
      for (let 提及 of 片段.提及列表) {
        let 论元表 = ir.内容.获得命题语义(提及.命题).论元表
        let 可承前省略题元候选 = (Object.entries(论元表) as Array<[题元角色, { key: string } | undefined]>)
          .filter(([, 实体]) => 实体 !== undefined && 片段前文实体.has(实体.key))
          .map(([角色]) => 角色)
        for (let 实体 of Object.values(论元表)) {
          片段前文实体.add(实体.key)
        }
        预计算约束.push({
          提及key: 提及.key,
          言语行为: ir.言语行为.get(提及),
          必须保留: (命题出现次数.get(提及.命题.key) ?? 0) <= 1,
          可承前省略题元候选,
          同片段可并入目标候选: 同片段提及keys.filter((key) => key !== 提及.key),
        })
      }
    }
    let 省略指导 =
      this.参数.省略倾向 === '尽量保留完整'
        ? '省略倾向为「尽量保留完整」：尽量保留各命题提及与题元论元，减少省略。'
        : this.参数.省略倾向 === '高度凝练留白'
          ? '省略倾向为「高度凝练留白」：积极省略已出现题元或冗余复提，追求极致精炼。'
          : '省略倾向为「适度承前省略」：在不影响理解的前提下省略承前可知的题元。'
    let 合并指导 =
      this.参数.句法合并倾向 === '独立成句'
        ? '句法合并倾向为「独立成句」：尽量保持并入目标为 null，让每条提及独立成句。'
        : this.参数.句法合并倾向 === '紧凑复合'
          ? '句法合并倾向为「紧凑复合」：积极将同片段内关联紧密的提及并入目标提及。'
          : '句法合并倾向为「适度合并」：仅对语义紧邻的同片段提及做适度句法合并。'
    let 提示 = [
      `说话人人设：${JSON.stringify(this.人设)}`,
      `信息裁剪参数：${JSON.stringify(this.参数)}`,
      `内容：${JSON.stringify(ir.内容.导出快照())}`,
      `话语计划：${JSON.stringify(ir.话语.导出快照())}`,
      `上游言语行为与预计算裁剪边界：${JSON.stringify(预计算约束)}`,
      省略指导,
      合并指导,
      '【理论原理与工程适配说明】',
      '1. 本模块对应经典 NLG 流水线中的「句子聚合（Sentence Aggregation）」与「零形回指/论元省略（Ellipsis）」，设计动机参考 Zipf 省力原则与 Sperber & Wilson 关联理论（删去可从上文直接恢复的冗余信息，保留核心信息增量）。',
      '2. 确定性减负说明：系统已为你算好每条提及的「必须保留」（唯一提及不可删）、「可承前省略题元候选」（仅限同片段前文已出场的实体）及「同片段可并入目标候选」。请依据文风节奏在这些合法候选中做灵魂取舍。',
      '为每个提及key决定保留开关、省略题元列表与同片段并入目标。须保留每个命题至少一次有效提及；没有合并时并入目标填 null。',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(信息裁剪决策Schema))}`,
    ].join('\n')

    let 信息裁剪 = await this.模型.调用JSON(
      '信息裁剪决策',
      '你是信息裁剪决策器，只输出每次提及的省略与合并参数。',
      提示,
      信息裁剪决策Schema.transform((响应) =>
        信息裁剪理论.从决策构造表(
          ir.内容,
          ir.话语,
          响应.提及决策.map(
            (项): 信息裁剪决策项 => ({
              提及: ir.话语.获得提及(项.提及key),
              保留该提及: 项.保留该提及,
              省略题元列表: 项.省略题元列表,
              并入目标提及key: 项.并入目标提及key,
            }),
          ),
        ),
      ),
    )
    return { 信息裁剪 }
  }
}

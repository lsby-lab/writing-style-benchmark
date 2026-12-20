import { z } from 'zod'
import type { 内容模型 } from '../ir/content-model.js'
import type { 命题提及, 话语计划 } from '../ir/discourse-plan.js'
import type { 信息结构注解 } from '../ir/ir.js'
import type { 人设参数配置 } from '../runtime/config.js'
import { 语言学理论, type 模型调用器 } from './type/theory-types.js'

export type 信息结构理论输入 = Readonly<{ 内容: 内容模型; 话语: 话语计划 }>
export type 信息结构理论配置 = Readonly<{ 人设: 人设参数配置; 模型: 模型调用器; 参数: 信息结构理论参数 }>
export type 信息结构理论产出 = Readonly<{ 信息结构: ReadonlyMap<命题提及, 信息结构注解> }>
export type 信息结构决策项 = Readonly<{
  提及: 命题提及
  焦点类型: '平铺信息焦点' | '对比纠偏焦点'
  预设依据: string | null
  信息包装: '新信息引入' | '已知承接' | '主题推进'
}>

export let 信息结构理论参数Schema = z
  .object({
    焦点约束倾向: z
      .enum(['严格预设许可', '适度对比凸显', '强对比修辞'])
      .describe('对对比纠偏焦点的语境预设约束严格程度'),
  })
  .strict()

export type 信息结构理论参数 = z.infer<typeof 信息结构理论参数Schema>

export let 信息结构决策Schema = z
  .object({
    提及决策: z
      .array(
        z
          .object({
            提及key: z.string().trim().min(1),
            焦点类型: z.enum(['平铺信息焦点', '对比纠偏焦点']),
            预设依据: z.string().trim().min(1).nullable(),
            信息包装: z.enum(['新信息引入', '已知承接', '主题推进']),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 【学术理论融合】基于 Lambrecht (1994) 信息结构理论、Rooth (1992) 替代语义与 Horn (1985/1989) 元语否定。
 * 规范每条提及的新旧信息包装与焦点类型，并以替代语义的预设可及性作为不变量，
 * 防止在缺乏语境替代集时无端引入对比纠偏焦点。
 */
export class 信息结构理论 extends 语言学理论<信息结构理论输入, 信息结构理论产出> {
  public static readonly 参数Schema = 信息结构理论参数Schema
  /**
   * 依据结构化决策构造信息结构表，并守住两项领域不变量：
   * 1. 话语计划中的每条提及必须完整覆盖且不得重复；
   * 2. 选用「对比纠偏焦点」时必须提供非空的「预设依据」，禁止无依据虚构对立替代项。
   */
  public static 从决策构造表(话语: 话语计划, 决策列表: readonly 信息结构决策项[]): ReadonlyMap<命题提及, 信息结构注解> {
    let 结构表 = new Map<命题提及, 信息结构注解>()
    for (let 项 of 决策列表) {
      if (结构表.has(项.提及)) throw new Error(`重复的信息结构决策：${项.提及.key}`)
      if (项.焦点类型 === '对比纠偏焦点' && (项.预设依据 === null || 项.预设依据.trim() === '')) {
        throw new Error(`提及 ${项.提及.key} 选用「对比纠偏焦点」时必须提供明确的预设依据`)
      }
      结构表.set(项.提及, {
        焦点类型: 项.焦点类型,
        预设依据: 项.焦点类型 === '平铺信息焦点' ? null : 项.预设依据,
        信息包装: 项.信息包装,
      })
    }

    for (let 提及 of 话语.获得提及列表()) {
      if (结构表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的信息结构决策`)
    }
    return 结构表
  }
  public readonly 名称 = '信息结构理论'
  private readonly 人设: 人设参数配置
  private readonly 参数: 信息结构理论参数
  private readonly 模型: 模型调用器

  public constructor(配置: 信息结构理论配置) {
    super()
    this.人设 = 配置.人设
    this.参数 = 信息结构理论参数Schema.parse(配置.参数)
    this.模型 = 配置.模型
  }

  public async 应用(ir: 信息结构理论输入): Promise<信息结构理论产出> {
    let 信息结构 = await this.模型.调用JSON(
      '信息结构决策',
      '你是语用学与信息结构决策器，依据预设可及性与替代语义为每条提及分配焦点类型与信息包装。',
      this.构造提示(ir.内容, ir.话语),
      信息结构决策Schema.transform((数据) =>
        信息结构理论.从决策构造表(
          ir.话语,
          数据.提及决策.map((项) => ({
            提及: ir.话语.获得提及(项.提及key),
            焦点类型: 项.焦点类型,
            预设依据: 项.预设依据,
            信息包装: 项.信息包装,
          })),
        ),
      ),
    )
    return { 信息结构 }
  }

  private 构造提示(内容: 内容模型, 话语: 话语计划): string {
    let 前视角主体: string | null = null
    let 提及列表 = 话语.获得片段列表().flatMap((片段) =>
      片段.提及列表.map((提及) => {
        let 语义 = 内容.获得命题语义(提及.命题)
        let 建议信息包装: '新信息引入' | '已知承接' | '主题推进' =
          提及.叙述用途 === '首次呈现' ? '新信息引入' : 前视角主体 === 片段.视角主体.key ? '主题推进' : '已知承接'
        前视角主体 = 片段.视角主体.key
        return { 提及key: 提及.key, 命题key: 提及.命题.key, 叙述用途: 提及.叙述用途, 建议信息包装, 语义 }
      }),
    )
    let 焦点指导 =
      this.参数.焦点约束倾向 === '强对比修辞'
        ? [
            '当前为「强对比修辞」倾向：积极挖掘命题之间或语境潜在的对立面与反差，只要内容或话语关系中能引申出可对比的替代项，即可使用「对比纠偏焦点」并在「预设依据」中简明交代对比锚点。',
          ]
        : this.参数.焦点约束倾向 === '适度对比凸显'
          ? [
              '当前为「适度对比凸显」倾向：常规陈述使用「平铺信息焦点」（预设依据填 null）；遇到转折、反驳或前后落差时，适度选用「对比纠偏焦点」并在「预设依据」中指出依据的命题或语境事实。',
            ]
          : [
              '默认优先使用无标记的「平铺信息焦点」（预设依据填 null），直接陈述当前命题新信息。',
              '仅当原文内容或话语关系中确实存在需要澄清的对立项或明确误解预设时，才使用「对比纠偏焦点」，并在「预设依据」中指出所依据的命题或语境事实；不得为了制造修辞反差而凭空虚构未被提及的否定预设。',
            ]
    return [
      `说话人人设：${JSON.stringify(this.人设)}`,
      `信息结构参数：${JSON.stringify(this.参数)}`,
      `内容关系：${JSON.stringify(内容.导出快照().内容关系列表)}`,
      `话语关系：${JSON.stringify(话语.导出快照().关系列表)}`,
      `待标注提及列表：${JSON.stringify(提及列表)}`,
      '【理论原理与工程适配说明】',
      '1. 基于 Lambrecht (1994) 信息结构理论、Rooth (1992) 替代语义与 Horn (1985/1989) 元语否定：说话人根据听话人当前工作记忆的可及性安排「信息包装」，并根据语境中是否存在显性或隐性对立替代集（Alternative Set）决定「焦点类型」。',
      '2. 信息包装判别标准：「新信息引入」（首次进入当前视野的新内容/新事件）、「已知承接」（顺承上文已激活实体或事件继续补充细节）、「主题推进」（以已知主题为锚点引出新述题或转入下一阶段）。',
      '为每条提及标注信息包装（新信息引入 / 已知承接 / 主题推进）与焦点类型（平铺信息焦点 / 对比纠偏焦点）。',
      ...焦点指导,
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(信息结构决策Schema))}`,
    ].join('\n')
  }
}

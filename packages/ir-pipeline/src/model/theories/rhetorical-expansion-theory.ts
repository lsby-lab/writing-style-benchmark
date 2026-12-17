import { z } from 'zod'
import type { 内容模型 } from '../ir/content-model.js'
import type { 命题提及, 话语计划 } from '../ir/discourse-plan.js'
import type { 信息裁剪注解, 修辞扩展卫星, 修辞扩展注解 } from '../ir/ir.js'
import type { 人设参数配置 } from '../runtime/config.js'
import { 语言学理论, type 模型调用器 } from './type/theory-types.js'

export type 修辞扩展理论输入 = Readonly<{
  内容: 内容模型
  话语: 话语计划
  信息裁剪: ReadonlyMap<命题提及, 信息裁剪注解>
}>
export type 修辞扩展理论配置 = Readonly<{ 人设: 人设参数配置; 模型: 模型调用器; 参数?: 修辞扩展理论参数 | undefined }>
export type 修辞扩展理论产出 = Readonly<{ 修辞扩展: ReadonlyMap<命题提及, 修辞扩展注解> }>
export type 修辞扩展决策项 = Readonly<{
  提及: 命题提及
  核心性: '主干核心' | '辅助支撑'
  卫星列表: readonly 修辞扩展卫星[]
}>

export let 修辞扩展卫星类型Schema = z.enum(['详述细化', '心理推演', '背景补全', '现场环境', '让步考量'])

export let 修辞扩展理论参数Schema = z
  .object({
    扩展强度: z.enum(['克制留白', '均衡展开', '细腻丰沛']).optional().describe('围绕核心命题展开卫星细节的力度'),
    偏好扩展方向: z
      .enum(['心理推演为主', '现场感官为主', '逻辑因果为主', '均衡'])
      .optional()
      .describe('篇幅展开时优先选用的卫星类型偏好'),
  })
  .strict()

export type 修辞扩展理论参数 = z.infer<typeof 修辞扩展理论参数Schema>

let 修辞扩展决策Schema = z
  .object({
    提及决策: z
      .array(
        z
          .object({
            提及key: z.string().trim().min(1),
            核心性: z.enum(['主干核心', '辅助支撑']),
            卫星列表: z
              .array(z.object({ 扩展类型: 修辞扩展卫星类型Schema, 扩展方向: z.string().trim().min(1) }).strict())
              .max(2),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 修辞扩展理论基于 RST 核心—卫星结构与 Halliday 逻辑-语义扩展（详述/延伸/增强），
 * 为已保留的命题提及规划受控的展开方向，使篇幅扩展依托具体内容维度而非空洞修辞。
 */
export class 修辞扩展理论 extends 语言学理论<修辞扩展理论输入, 修辞扩展理论产出> {
  public static readonly 参数Schema = 修辞扩展理论参数Schema
  /**
   * 依据结构化决策构造修辞扩展表，并守住两项领域不变量：
   * 1. 话语计划中的每条提及必须完整覆盖且不得重复；
   * 2. 已被信息裁剪省略的提及不得挂载非空扩展卫星。
   */
  public static 从决策构造表(
    话语: 话语计划,
    信息裁剪: ReadonlyMap<命题提及, 信息裁剪注解>,
    决策列表: readonly 修辞扩展决策项[],
  ): ReadonlyMap<命题提及, 修辞扩展注解> {
    let 扩展表 = new Map<命题提及, 修辞扩展注解>()
    for (let 项 of 决策列表) {
      if (扩展表.has(项.提及)) throw new Error(`重复的修辞扩展决策：${项.提及.key}`)
      let 裁剪 = 信息裁剪.get(项.提及)
      if (裁剪 === undefined) throw new Error(`提及 ${项.提及.key} 缺少信息裁剪注解`)
      if (裁剪.保留该提及 === false && 项.卫星列表.length > 0) {
        throw new Error(`已省略的提及 ${项.提及.key} 不得挂载扩展卫星`)
      }
      扩展表.set(项.提及, { 核心性: 项.核心性, 卫星列表: 项.卫星列表.map((卫星) => ({ ...卫星 })) })
    }

    for (let 提及 of 话语.获得提及列表()) {
      if (扩展表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的修辞扩展决策`)
    }
    return 扩展表
  }
  public readonly 名称 = '修辞扩展理论'
  private readonly 人设: 人设参数配置
  private readonly 参数: 修辞扩展理论参数
  private readonly 模型: 模型调用器

  public constructor(配置: 修辞扩展理论配置) {
    super()
    this.人设 = 配置.人设
    this.参数 = 修辞扩展理论参数Schema.parse(配置.参数 ?? {})
    this.模型 = 配置.模型
  }

  public async 应用(ir: 修辞扩展理论输入): Promise<修辞扩展理论产出> {
    let 修辞扩展 = await this.模型.调用JSON(
      '修辞扩展决策',
      '你是基于修辞结构理论（RST）与系统功能语法扩展系统的语篇规划器，只输出每条提及的核心性与扩展卫星。',
      this.构造提示(ir.内容, ir.话语, ir.信息裁剪),
      修辞扩展决策Schema.transform((数据) =>
        修辞扩展理论.从决策构造表(
          ir.话语,
          ir.信息裁剪,
          数据.提及决策.map((项) => ({ 提及: ir.话语.获得提及(项.提及key), 核心性: 项.核心性, 卫星列表: 项.卫星列表 })),
        ),
      ),
    )
    return { 修辞扩展 }
  }

  private 构造提示(内容: 内容模型, 话语: 话语计划, 信息裁剪: ReadonlyMap<命题提及, 信息裁剪注解>): string {
    let 片段列表 = 话语
      .获得片段列表()
      .map((片段) => ({
        片段key: 片段.key,
        目标字数: 片段.目标字数,
        提及们: 片段.提及列表.map((提及) => ({
          提及key: 提及.key,
          保留该提及: 信息裁剪.get(提及)?.保留该提及 ?? true,
          语义: 内容.获得命题语义(提及.命题),
        })),
      }))
    return [
      `说话人人设：${JSON.stringify(this.人设)}`,
      `修辞扩展参数：${JSON.stringify(this.参数)}`,
      `片段目标字数与保留提及：${JSON.stringify(片段列表)}`,
      '依据 RST（核心 Nucleus + 卫星 Satellite）与 Halliday 逻辑-语义扩展（详述/延伸/增强），为需要达成片段目标字数的保留提及规划 0～2 个扩展卫星。',
      '核心性区分「主干核心」与「辅助支撑」。已省略的提及（保留该提及=false）的卫星列表必须为空数组 []。',
      '卫星类型说明：详述细化（将抽象事实化为具体动作或状态）、心理推演（展现说话人的思量与权衡）、背景补全（交代前因或前提）、现场环境（在场感官或动作质地）、让步考量（补充限制条件或例外）。',
      '每条卫星的「扩展方向」用简明短语说明允许补充的内容指向，不得虚构与原命题矛盾的独立主线事件。',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(修辞扩展决策Schema))}`,
    ].join('\n')
  }
}

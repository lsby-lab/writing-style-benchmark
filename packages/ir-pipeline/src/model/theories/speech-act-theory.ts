import { z } from 'zod'
import type { 内容模型, 题元角色 } from '../ir/content-model.js'
import { 题元角色Schema } from '../ir/content-schema.js'
import type { 命题提及, 话语计划 } from '../ir/discourse-plan.js'
import type { 全局人设假设, 礼貌策略注解, 言语行为注解, 语域注解 } from '../ir/ir.js'
import type { 人设参数配置 } from '../runtime/config.js'
import { 语言学理论, type 模型调用器 } from './type/theory-types.js'

export type 言语行为类型 = 言语行为注解['行为']
export type 言语行为理论输入 = Readonly<{
  人设: 全局人设假设
  语域: 语域注解
  内容: 内容模型
  话语: 话语计划
  礼貌策略: ReadonlyMap<命题提及, 礼貌策略注解>
}>
export type 言语行为理论配置 = Readonly<{ 人设: 人设参数配置; 模型: 模型调用器; 参数: 言语行为理论参数 }>
export type 言语行为理论产出 = Readonly<{ 言语行为: ReadonlyMap<命题提及, 言语行为注解> }>
export type 言语行为决策项 = Readonly<{
  提及: 命题提及
  言语行为: 言语行为类型
  情绪强度: number
  针对题元?: 题元角色 | undefined
  情绪极性?: '正面' | '负面' | '惊讶' | undefined
}>

export let 言语行为理论参数Schema = z
  .object({
    语力偏好: z.enum(['陈述为主', '夹叙夹议反问', '情绪外放感叹']).describe('整体偏好的以言行事语力倾向'),
    情绪波动幅度: z.enum(['克制平稳', '适中起伏', '强烈鲜明']).describe('语力强度的起伏幅度'),
    允许行为列表: z
      .array(z.enum(['断言', '质问', '祈使', '感叹', '反讽']))
      .min(1)
      .describe('允许选用的言语行为类型白名单'),
  })
  .strict()

export type 言语行为理论参数 = z.infer<typeof 言语行为理论参数Schema>

export let 言语行为决策Schema = z
  .object({
    提及决策: z
      .array(
        z
          .object({
            提及key: z.string().trim().min(1),
            言语行为: z.enum(['断言', '质问', '祈使', '感叹', '反讽']),
            情绪强度: z.number().min(0).max(1),
            针对题元: 题元角色Schema.optional(),
            情绪极性: z.enum(['正面', '负面', '惊讶']).optional(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 【学术理论＋工程裁剪】基于 Austin (1962) 与 Searle (1969/1976) 的言语行为理论（Speech Act Theory），
 * 用于确定每次命题提及的以言行事之力（Illocutionary Force）。
 * 工程上结合写作任务需求对 Searle 经典分类做了适配与扩展（例如将偏修辞/会话隐涵的「反讽」纳入独立行为类型），
 * 对外结合上游礼貌策略与交际语境产出并校验完整的言语行为注解表。
 */
export class 言语行为理论 extends 语言学理论<言语行为理论输入, 言语行为理论产出> {
  public static readonly 参数Schema = 言语行为理论参数Schema
  /** 依据结构化决策构造言语行为映射，严格校验区间 [0, 1] 与提及完整性。 */
  public static 从决策构造表(话语: 话语计划, 决策列表: readonly 言语行为决策项[]): ReadonlyMap<命题提及, 言语行为注解> {
    let 行为表 = new Map<命题提及, 言语行为注解>()
    for (let 项 of 决策列表) {
      if (行为表.has(项.提及)) throw new Error(`重复的言语行为决策：${项.提及.key}`)
      if (Number.isFinite(项.情绪强度) === false || 项.情绪强度 < 0 || 项.情绪强度 > 1) {
        throw new Error(`提及 ${项.提及.key} 的情绪强度必须位于 [0, 1] 区间`)
      }
      行为表.set(项.提及, 言语行为理论.构造注解(项))
    }
    for (let 提及 of 话语.获得提及列表()) {
      if (行为表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的言语行为决策`)
    }
    return 行为表
  }
  private static 构造注解(项: 言语行为决策项): 言语行为注解 {
    switch (项.言语行为) {
      case '断言':
        return { 行为: '断言', 确定度: 项.情绪强度 }
      case '质问':
        if (项.针对题元 === undefined) throw new Error(`提及 ${项.提及.key} 的质问言语行为缺少针对题元`)
        return { 行为: '质问', 针对题元: 项.针对题元, 挑衅度: 项.情绪强度 }
      case '祈使':
        return { 行为: '祈使', 强迫度: 项.情绪强度 }
      case '感叹':
        if (项.情绪极性 === undefined) throw new Error(`提及 ${项.提及.key} 的感叹言语行为缺少情绪极性`)
        return { 行为: '感叹', 情绪极性: 项.情绪极性 }
      case '反讽':
        return { 行为: '反讽', 字面反转: true }
    }
  }
  public readonly 名称 = '言语行为理论'
  private readonly 人设: 人设参数配置
  private readonly 参数: 言语行为理论参数
  private readonly 模型: 模型调用器

  public constructor(配置: 言语行为理论配置) {
    super()
    this.人设 = 配置.人设
    this.参数 = 言语行为理论参数Schema.parse(配置.参数)
    this.模型 = 配置.模型
  }

  public async 应用(ir: 言语行为理论输入): Promise<言语行为理论产出> {
    let 礼貌摘要 = ir.话语.获得提及列表().map((提及) => ({ 提及key: 提及.key, 礼貌策略: ir.礼貌策略.get(提及) }))
    let 语力指导 =
      this.参数.语力偏好 === '陈述为主'
        ? '语力偏好为「陈述为主」：优先选用「断言」，仅在语义强烈需求时少量使用其他语力。'
        : this.参数.语力偏好 === '夹叙夹议反问'
          ? '语力偏好为「夹叙夹议反问」：在「断言」之外适度穿插「质问」或「反讽」以形成追问与议论感。'
          : '语力偏好为「情绪外放感叹」：积极运用「感叹」「质问」或「祈使」传递鲜明情绪。'
    let 波动指导 = `情绪波动幅度为「${this.参数.情绪波动幅度}」：${
      this.参数.情绪波动幅度 === '克制平稳'
        ? '情绪强度整体保持中低水平、平缓过渡。'
        : this.参数.情绪波动幅度 === '强烈鲜明'
          ? '情绪强度可根据转折拉大落差、突出对比。'
          : '情绪强度随内容推进适度起伏。'
    }`
    let 提示 = [
      `说话人人设：${JSON.stringify(this.人设)}`,
      `言语行为参数：${JSON.stringify(this.参数)}`,
      `交际语境：${JSON.stringify({ 人设: ir.人设, 语域: ir.语域 })}`,
      `内容：${JSON.stringify(ir.内容.导出快照())}`,
      `话语计划：${JSON.stringify(ir.话语.导出快照())}`,
      `上游礼貌策略约束：${JSON.stringify(礼貌摘要)}`,
      语力指导,
      波动指导,
      '【理论原理与工程适配说明】',
      '1. Austin & Searle 言语行为理论核心在于区分「命题内容（说了什么事实）」与「以言行事之力（Illocutionary Force，说话想达成什么交际动作）」。',
      '2. 工程适配（魔改）：本项目将 Searle 经典五分法裁剪并扩展为更贴合中文写作的五类行为——「断言」（陈述或判断事实）、「质问」（向特定题元追问或质疑，须填针对题元）、「祈使」（要求、建议或呼吁）、「感叹」（抒发强烈情绪，须填情绪极性），并特别将传统语用学中属于会话隐涵的「反讽」提升为独立行为标签（用于表达字面平静或肯定、实则讽刺反转的语力）。',
      `依据言语行为理论与上游礼貌策略约束，为每个提及key选择言语行为（${this.参数.允许行为列表.join('/')}）及 [0, 1] 情绪强度；选用「质问」时填写「针对题元」，选用「感叹」时填写「情绪极性」（正面/负面/惊讶）。`,
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(言语行为决策Schema))}`,
    ].join('\n')

    let 允许集合 = new Set(this.参数.允许行为列表)
    let 言语行为 = await this.模型.调用JSON(
      '言语行为决策',
      '你是言语行为决策器，只输出每次提及的语力行为与强度。',
      提示,
      言语行为决策Schema.transform((响应) =>
        言语行为理论.从决策构造表(
          ir.话语,
          响应.提及决策.map((项): 言语行为决策项 => {
            if (允许集合.has(项.言语行为) === false) {
              throw new Error(`提及 ${项.提及key} 选用了不允许的言语行为：${项.言语行为}`)
            }
            return {
              提及: ir.话语.获得提及(项.提及key),
              言语行为: 项.言语行为,
              情绪强度: 项.情绪强度,
              针对题元: 项.针对题元,
              情绪极性: 项.情绪极性,
            }
          }),
        ),
      ),
    )
    return { 言语行为 }
  }
}

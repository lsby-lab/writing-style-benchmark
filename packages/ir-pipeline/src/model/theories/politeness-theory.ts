import { z } from 'zod'
import type { 内容模型 } from '../ir/content-model.js'
import type { 命题提及, 话语计划 } from '../ir/discourse-plan.js'
import type { 全局人设假设, 礼貌策略注解, 语域注解 } from '../ir/ir.js'
import type { 人设参数配置 } from '../runtime/config.js'
import { 语言学理论, type 模型调用器 } from './type/theory-types.js'

export type 礼貌理论输入 = Readonly<{ 人设: 全局人设假设; 语域: 语域注解; 内容: 内容模型; 话语: 话语计划 }>
export type 礼貌理论配置 = Readonly<{ 人设: 人设参数配置; 模型: 模型调用器; 参数?: 礼貌理论参数 | undefined }>
export type 礼貌理论产出 = Readonly<{ 礼貌策略: ReadonlyMap<命题提及, 礼貌策略注解> }>
export type 礼貌策略决策项 = Readonly<{
  提及: 命题提及
  面子威胁度: 礼貌策略注解['面子威胁度']
  策略: 礼貌策略注解['策略']
}>

export let 礼貌理论参数Schema = z
  .object({
    缓冲倾向: z.enum(['直白率真', '适度顾全', '委婉克制']).optional().describe('面对潜在面子威胁时的总体缓冲偏好'),
  })
  .strict()

export type 礼貌理论参数 = z.infer<typeof 礼貌理论参数Schema>

let 威胁度权重表: Record<礼貌策略注解['面子威胁度'], number> = { 低: 0.2, 中: 0.5, 高: 0.85 }

let 礼貌决策Schema = z
  .object({
    提及决策: z
      .array(
        z
          .object({
            提及key: z.string().trim().min(1),
            面子威胁度: z.enum(['低', '中', '高']),
            礼貌策略: z.enum(['直接无缓冲', '正礼貌拉近', '负礼貌退让', '隐晦暗示']),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 礼貌策略理论基于 Brown & Levinson 面子威胁理论评估交际缓冲策略。
 * 它内部封装了人设参数、缓冲倾向参数、模型调用器与面子负担度校验规则。
 * 对外能够为每次命题提及生成并校验无遗漏、无重复的礼貌策略注解。
 */
export class 礼貌策略理论 extends 语言学理论<礼貌理论输入, 礼貌理论产出> {
  public static readonly 参数Schema = 礼貌理论参数Schema
  /** 计算理论面子负担度 W_x = D(S, H) + |P(H, S)| + R_x。 */
  public static 计算面子负担度(权力差: number, 社交距离: number, 面子威胁度: 礼貌策略注解['面子威胁度']): number {
    if (Number.isFinite(权力差) === false || Number.isFinite(社交距离) === false) {
      throw new Error('权力差与社交距离必须为有限数值')
    }
    return 社交距离 + Math.abs(权力差) + 威胁度权重表[面子威胁度]
  }
  /** 依据结构化决策构造礼貌策略映射，严格校验无重复、无遗漏、无未知提及。 */
  public static 从决策构造表(话语: 话语计划, 决策列表: readonly 礼貌策略决策项[]): ReadonlyMap<命题提及, 礼貌策略注解> {
    let 策略表 = new Map<命题提及, 礼貌策略注解>()
    for (let 项 of 决策列表) {
      if (策略表.has(项.提及)) throw new Error(`重复的礼貌策略决策：${项.提及.key}`)
      策略表.set(项.提及, { 面子威胁度: 项.面子威胁度, 策略: 项.策略 })
    }
    for (let 提及 of 话语.获得提及列表()) {
      if (策略表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的礼貌策略决策`)
    }
    return 策略表
  }
  public readonly 名称 = '礼貌策略理论'
  private readonly 人设: 人设参数配置
  private readonly 参数: 礼貌理论参数
  private readonly 模型: 模型调用器

  public constructor(配置: 礼貌理论配置) {
    super()
    this.人设 = 配置.人设
    this.参数 = 礼貌理论参数Schema.parse(配置.参数 ?? {})
    this.模型 = 配置.模型
  }

  public async 应用(ir: 礼貌理论输入): Promise<礼貌理论产出> {
    let 提示 = [
      `说话人人设：${JSON.stringify(this.人设)}`,
      `礼貌策略参数：${JSON.stringify(this.参数)}`,
      `交际语境：权力差=${ir.语域.权力差}，社交距离=${ir.语域.社交距离}，话题=${ir.语域.语场话题}，媒介=${ir.语域.语式媒介}`,
      `内容：${JSON.stringify(ir.内容.导出快照())}`,
      `话语计划：${JSON.stringify(ir.话语.导出快照())}`,
      '依据 Brown & Levinson 礼貌理论，为每个提及key评估面子威胁度（低/中/高）与对应礼貌缓冲策略。',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(礼貌决策Schema))}`,
    ].join('\n')

    let 礼貌策略 = await this.模型.调用JSON(
      '礼貌策略决策',
      '你是礼貌策略语用决策器，只输出每次提及的礼貌策略。',
      提示,
      礼貌决策Schema.transform((响应) =>
        礼貌策略理论.从决策构造表(
          ir.话语,
          响应.提及决策.map(
            (项): 礼貌策略决策项 => ({
              提及: ir.话语.获得提及(项.提及key),
              面子威胁度: 项.面子威胁度,
              策略: 项.礼貌策略,
            }),
          ),
        ),
      ),
    )
    return { 礼貌策略 }
  }
}

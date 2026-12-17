import { z } from 'zod'
import type { 内容模型 } from '../ir/content-model.js'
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
export type 言语行为理论配置 = Readonly<{ 人设: 人设参数配置; 模型: 模型调用器; 参数?: 言语行为理论参数 | undefined }>
export type 言语行为理论产出 = Readonly<{ 言语行为: ReadonlyMap<命题提及, 言语行为注解> }>
export type 言语行为决策项 = Readonly<{ 提及: 命题提及; 言语行为: 言语行为类型; 情绪强度: number }>

export let 言语行为理论参数Schema = z
  .object({
    语力偏好: z.enum(['陈述为主', '夹叙夹议反问', '情绪外放感叹']).optional().describe('整体偏好的以言行事语力倾向'),
    情绪波动幅度: z.enum(['克制平稳', '适中起伏', '强烈鲜明']).optional().describe('语力强度的起伏幅度'),
  })
  .strict()

export type 言语行为理论参数 = z.infer<typeof 言语行为理论参数Schema>

let 言语行为决策Schema = z
  .object({
    提及决策: z
      .array(
        z
          .object({
            提及key: z.string().trim().min(1),
            言语行为: z.enum(['断言', '质问', '祈使', '感叹', '反讽']),
            情绪强度: z.number().min(0).max(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 言语行为理论用于确定每次命题提及的以言行事之力（断言、质问、祈使、感叹或反讽）。
 * 它内部封装了人设参数、语力偏好与情绪波动参数、模型调用器以及语力强度区间约束。
 * 对外能够结合上游礼貌策略与交际语境，产出完整且合法的言语行为注解表。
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
      行为表.set(项.提及, 言语行为理论.构造注解(项.言语行为, 项.情绪强度))
    }
    for (let 提及 of 话语.获得提及列表()) {
      if (行为表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的言语行为决策`)
    }
    return 行为表
  }
  private static 构造注解(行为: 言语行为类型, 情绪强度: number): 言语行为注解 {
    switch (行为) {
      case '断言':
        return { 行为: '断言', 确定度: 情绪强度 }
      case '质问':
        return { 行为: '质问', 针对题元: '施事', 挑衅度: 情绪强度 }
      case '祈使':
        return { 行为: '祈使', 强迫度: 情绪强度 }
      case '感叹':
        return { 行为: '感叹', 情绪极性: '正面' }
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
    this.参数 = 言语行为理论参数Schema.parse(配置.参数 ?? {})
    this.模型 = 配置.模型
  }

  public async 应用(ir: 言语行为理论输入): Promise<言语行为理论产出> {
    let 礼貌摘要 = ir.话语.获得提及列表().map((提及) => ({ 提及key: 提及.key, 礼貌策略: ir.礼貌策略.get(提及) }))
    let 提示 = [
      `说话人人设：${JSON.stringify(this.人设)}`,
      `言语行为参数：${JSON.stringify(this.参数)}`,
      `交际语境：${JSON.stringify({ 人设: ir.人设, 语域: ir.语域 })}`,
      `内容：${JSON.stringify(ir.内容.导出快照())}`,
      `话语计划：${JSON.stringify(ir.话语.导出快照())}`,
      `上游礼貌策略约束：${JSON.stringify(礼貌摘要)}`,
      '依据言语行为理论与上游礼貌策略约束，为每个提及key选择言语行为（断言/质问/祈使/感叹/反讽）及 [0, 1] 情绪强度。',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(言语行为决策Schema))}`,
    ].join('\n')

    let 言语行为 = await this.模型.调用JSON(
      '言语行为决策',
      '你是言语行为决策器，只输出每次提及的语力行为与强度。',
      提示,
      言语行为决策Schema.transform((响应) =>
        言语行为理论.从决策构造表(
          ir.话语,
          响应.提及决策.map(
            (项): 言语行为决策项 => ({
              提及: ir.话语.获得提及(项.提及key),
              言语行为: 项.言语行为,
              情绪强度: 项.情绪强度,
            }),
          ),
        ),
      ),
    )
    return { 言语行为 }
  }
}

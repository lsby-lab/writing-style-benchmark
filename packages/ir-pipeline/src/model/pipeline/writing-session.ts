import { z } from 'zod'
import { 正文候选, 正文结构Schema } from '../ir/body-candidate.js'
import { 规划错误 } from '../ir/plan-errors.js'
import { 合并风格参数, 风格参数Schema, type 可选风格参数配置, type 风格参数配置 } from '../runtime/config.js'
import type { 模型调用器 } from '../theories/theory-types.js'
import { 推断题目类型, 构建完整IR, 构造基础IR, type 题目类型 } from './ir-planner.js'
import { 构造全篇正文提示 } from './pipeline-base.js'
import { 编译IR渲染清单 } from './render-manifest.js'
import { 编译渲染例句提示 } from './style-exemplars.js'

export type 步骤说明书 = Readonly<{ 步骤: string; 系统提示: string; 用户提示: string; jsonSchema: unknown }>

export type 会话推进结果 =
  | Readonly<{ 状态: '等待输入'; 会话id: string; 说明书: 步骤说明书 }>
  | Readonly<{ 状态: '校验失败'; 会话id: string; 错误信息: string; 说明书: 步骤说明书 }>
  | Readonly<{ 状态: '已完成'; 会话id: string; 正文: string }>

type 待决策节点 = { 说明书: 步骤说明书; 验证并解析: (载荷: unknown) => unknown; 解决: (解析值: unknown) => void }

export let IR写作会话快照Schema = z
  .object({
    会话id: z.string().trim().min(1),
    写作任务: z.string().trim().min(1),
    风格: 风格参数Schema,
    题目类型: z.enum(['article', 'rewrite', 'dialogue']),
    已提交载荷列表: z.array(z.unknown()),
  })
  .strict()

export type IR写作会话快照 = z.infer<typeof IR写作会话快照Schema>

/**
 * IR写作会话代表一次由外部智能体反向驱动的受控写作过程。
 * 它内部封装了会话标识、目标风格、理论推进状态机以及对外部提交载荷的领域校验闭环，
 * 不依赖任何后端大模型客户端。
 * 对外支持启动会话获取首步说明书、按步提交结构化决策并最终交付经过完整校验的正文。
 */
export class IR写作会话 {
  /** 创建并启动一个新的受控写作会话，推进到首个需要外部智能体决策的步骤。 */
  public static async 启动(输入: {
    写作任务: string
    风格?: 可选风格参数配置 | undefined
    题目?: { kind: 题目类型 } | undefined
  }): Promise<{ 会话: IR写作会话; 结果: 会话推进结果 }> {
    let 会话 = new IR写作会话(输入)
    会话.启动后台理论流程()
    let 结果 = await 会话.等待下一状态()
    return { 会话, 结果 }
  }
  /** 从序列化的会话快照恢复受控写作会话，重放历史决策并推进到中断前等待的步骤。 */
  public static async 从快照恢复(原始快照: unknown): Promise<IR写作会话> {
    let 快照 = IR写作会话快照Schema.parse(原始快照)
    let 会话 = new IR写作会话({
      写作任务: 快照.写作任务,
      风格: 快照.风格,
      题目: { kind: 快照.题目类型 },
      预设会话id: 快照.会话id,
      预设已解析风格: 快照.风格,
      预设历史载荷: 快照.已提交载荷列表,
    })
    会话.启动后台理论流程(快照.已提交载荷列表)
    await 会话.等待下一状态()
    return 会话
  }

  public readonly 会话id: string
  private readonly 写作任务: string
  private readonly 风格: 风格参数配置
  private readonly 题目类型: 题目类型
  private readonly 已提交载荷列表: unknown[]
  private 当前挂起: 待决策节点 | null = null
  private 最终正文: string | null = null
  private 致命错误: Error | null = null
  private 唤醒等待外部: (() => void) | null = null

  private constructor(输入: {
    写作任务: string
    风格?: 可选风格参数配置 | undefined
    题目?: { kind: 题目类型 } | undefined
    预设会话id?: string | undefined
    预设已解析风格?: 风格参数配置 | undefined
    预设历史载荷?: unknown[] | undefined
  }) {
    if (输入.写作任务.trim() === '') throw new Error('写作任务不能为空')
    this.会话id = 输入.预设会话id ?? globalThis.crypto.randomUUID()
    this.写作任务 = 输入.写作任务.trim()
    this.风格 = 输入.预设已解析风格 ?? 合并风格参数(输入.风格)
    this.题目类型 = 推断题目类型(this.写作任务, 输入.题目)
    this.已提交载荷列表 = 输入.预设历史载荷 !== undefined ? [...输入.预设历史载荷] : []
  }

  /** 导出当前会话的可序列化快照，用于在持久层保存并在重启后恢复。 */
  public 导出快照(): IR写作会话快照 {
    return {
      会话id: this.会话id,
      写作任务: this.写作任务,
      风格: this.风格,
      题目类型: this.题目类型,
      已提交载荷列表: [...this.已提交载荷列表],
    }
  }

  /** 向当前挂起的理论步骤提交 JSON 载荷；校验失败时保留当前步骤并返回具体错误信息。 */
  public async 提交当前步骤(载荷: unknown): Promise<会话推进结果> {
    if (this.致命错误 !== null) throw this.致命错误
    if (this.最终正文 !== null) throw new Error(`会话 ${this.会话id} 已完成，不可重复提交`)
    let 挂起 = this.当前挂起
    if (挂起 === null) throw new Error(`会话 ${this.会话id} 当前没有等待输入的步骤`)

    try {
      let 解析值 = 挂起.验证并解析(载荷)
      this.已提交载荷列表.push(载荷)
      this.当前挂起 = null
      挂起.解决(解析值)
      return await this.等待下一状态()
    } catch (错误) {
      let 错误信息 =
        错误 instanceof 规划错误
          ? JSON.stringify(错误.问题列表, null, 2)
          : 错误 instanceof Error
            ? 错误.message
            : String(错误)
      return { 状态: '校验失败', 会话id: this.会话id, 错误信息, 说明书: 挂起.说明书 }
    }
  }

  private 启动后台理论流程(重放载荷列表: readonly unknown[] = []): void {
    let 重放游标 = 0
    let 反向模型: 模型调用器 = {
      调用JSON: <T>(阶段: string, 系统提示: string, 用户提示: string, schema: z.ZodType<T>): Promise<T> => {
        if (重放游标 < 重放载荷列表.length) {
          let 历史载荷 = 重放载荷列表[重放游标]
          重放游标 += 1
          return Promise.resolve(schema.parse(历史载荷))
        }
        return new Promise<T>((resolve) => {
          this.当前挂起 = {
            说明书: { 步骤: 阶段, 系统提示, 用户提示, jsonSchema: z.toJSONSchema(schema, { io: 'input' }) },
            验证并解析: (载荷: unknown): T => schema.parse(载荷),
            解决: (解析值: unknown): void => resolve(解析值 as T),
          }
          this.通知外部()
        })
      },
    }

    void this.运行理论主干(反向模型).catch((错误: unknown) => {
      this.致命错误 = 错误 instanceof Error ? 错误 : new Error(String(错误))
      this.通知外部()
    })
  }

  private async 运行理论主干(模型: 模型调用器): Promise<void> {
    let 基础ir = 构造基础IR({
      原始任务: this.写作任务,
      提示任务: this.写作任务,
      题目类型: this.题目类型,
      风格: this.风格,
    })
    let 最终IR = await 构建完整IR({ 基础ir, 风格: this.风格, 模型 })

    let 渲染清单 = 编译IR渲染清单(最终IR)
    let 例句提示 = 编译渲染例句提示(this.风格)
    let 候选 = await 模型.调用JSON(
      '整篇正文直出',
      '你是受限表层写作者，依据固定内容与话语计划完成自然的中文作品。',
      构造全篇正文提示(渲染清单, this.写作任务, this.风格, 例句提示),
      正文结构Schema.transform((结构) => new 正文候选({ 结构, 话语: 最终IR.话语, 题目类型: this.题目类型 })),
    )
    this.最终正文 = 候选.获得正文()
    this.通知外部()
  }

  private 通知外部(): void {
    let 回调 = this.唤醒等待外部
    this.唤醒等待外部 = null
    回调?.()
  }

  private async 等待下一状态(): Promise<会话推进结果> {
    if (this.致命错误 === null && this.最终正文 === null && this.当前挂起 === null) {
      await new Promise<void>((resolve) => {
        this.唤醒等待外部 = resolve
      })
    }
    if (this.致命错误 !== null) throw this.致命错误
    if (this.最终正文 !== null) {
      return { 状态: '已完成', 会话id: this.会话id, 正文: this.最终正文 }
    }
    if (this.当前挂起 !== null) {
      return { 状态: '等待输入', 会话id: this.会话id, 说明书: this.当前挂起.说明书 }
    }
    throw new Error('会话状态异常：未产出任何结果')
  }
}

import { jsonrepair } from 'jsonrepair'
import OpenAI from 'openai'
import type { z } from 'zod'
import { 规划错误 } from '../ir/plan-errors.js'
import type { 模型调用器, 模型调用选项 } from '../theories/type/theory-types.js'

export type 模型连接参数 = Readonly<{
  baseUrl: string
  apiKey: string
  model: string
  支持温度?: boolean | undefined
  支持JSON模式?: boolean | undefined
  /** 原样并入每次请求体的服务商专有字段，例如关闭思考模式的开关。 */
  附加请求参数?: Readonly<Record<string, unknown>> | undefined
  /** 同时在途的请求上限；超出的请求排队，等前面的请求完成后再发。不填表示不限。 */
  最大并发?: number | undefined
}>

export type 模型调用记录 = Readonly<{
  阶段: string
  轮次: number
  耗时毫秒: number
  输入token: number
  输出token: number
  校验错误: string | null
  /** 未通过校验时模型的原始回复，便于排查；通过时为 null。 */
  原始输出: string | null
}>

function 解析JSON文本(文本: string): unknown {
  try {
    return JSON.parse(文本)
  } catch {
    return JSON.parse(jsonrepair(文本))
  }
}

function 描述校验错误(错误: unknown): string {
  if (错误 instanceof 规划错误) return JSON.stringify(错误.问题列表)
  return 错误 instanceof Error ? 错误.message : String(错误)
}

/** 模型在限定次数内始终无法通过某一步的校验。 */
export class 模型校验失败 extends Error {
  public readonly 阶段: string
  public readonly 原因: string

  public constructor(阶段: string, 轮次: number, 原因: string) {
    super(`${阶段}连续 ${String(轮次)} 次未通过校验：${原因}`)
    this.阶段 = 阶段
    this.原因 = 原因
  }
}

/** 直接调用 OpenAI 兼容接口取得 JSON，校验失败时把原因反馈给模型修正，次数用尽则报错。 */
export class JSON模型调用器 implements 模型调用器 {
  private readonly 连接: 模型连接参数
  private readonly 客户端: OpenAI
  private readonly 默认温度: number
  private readonly 默认最多轮次: number
  private readonly 记录列表: 模型调用记录[] = []
  private 在途数 = 0
  private readonly 等待队列: (() => void)[] = []

  public constructor(连接: 模型连接参数, 默认: { 温度: number; 最多轮次: number }) {
    this.连接 = 连接
    this.默认温度 = 默认.温度
    this.默认最多轮次 = 默认.最多轮次
    if (连接.最大并发 !== undefined && (Number.isSafeInteger(连接.最大并发) === false || 连接.最大并发 < 1))
      throw new Error('最大并发须为正整数')
    this.客户端 = new OpenAI({
      baseURL: 连接.baseUrl,
      apiKey: 连接.apiKey === '' ? 'unused' : 连接.apiKey,
      dangerouslyAllowBrowser: true,
    })
  }

  public async 调用JSON<T>(
    阶段: string,
    系统提示: string,
    用户提示: string,
    schema: z.ZodType<T>,
    选项?: 模型调用选项,
  ): Promise<T> {
    let 最多轮次 = 选项?.最多轮次 ?? this.默认最多轮次
    let 消息列表: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: 'system', content: `${系统提示}\n只输出一个合法 JSON 对象，不要包含 Markdown 代码块或多余解释。` },
      { role: 'user', content: `${用户提示}\nJSON 协议只说明字段和可选值，不要在回答中复述协议本身。` },
    ]
    let 最后原因 = ''
    for (let 轮次 = 1; 轮次 <= 最多轮次; 轮次++) {
      await this.占用名额()
      let 开始 = Date.now()
      let 响应: OpenAI.Chat.Completions.ChatCompletion
      try {
        响应 = await this.客户端.chat.completions.create({
          model: this.连接.model,
          messages: 消息列表,
          ...(this.连接.支持温度 === false ? {} : { temperature: 选项?.温度 ?? this.默认温度 }),
          ...(this.连接.支持JSON模式 === false ? {} : { response_format: { type: 'json_object' as const } }),
          ...this.连接.附加请求参数,
        })
      } finally {
        this.释放名额()
      }
      let 选择 = 响应.choices[0]
      let 文本 = 选择?.message.content?.trim() ?? ''
      let 记录 = (校验错误: string | null): void => {
        this.记录列表.push({
          阶段,
          轮次,
          耗时毫秒: Date.now() - 开始,
          输入token: 响应.usage?.prompt_tokens ?? 0,
          输出token: 响应.usage?.completion_tokens ?? 0,
          校验错误,
          原始输出: 校验错误 === null ? null : 文本,
        })
      }
      if (选择?.finish_reason === 'length') {
        记录('输出被截断')
        throw new Error(`${阶段}的输出超过模型单次长度上限，请缩短任务篇幅或换用输出上限更高的模型`)
      }
      try {
        let 结果 = await schema.parseAsync(解析JSON文本(文本))
        记录(null)
        return 结果
      } catch (错误) {
        最后原因 = 描述校验错误(错误)
        记录(最后原因)
        消息列表.push(
          { role: 'assistant', content: 文本 === '' ? '（空回复）' : 文本 },
          { role: 'user', content: `校验失败：\n${最后原因}\n请修正后重新输出完整 JSON 对象。` },
        )
      }
    }
    throw new 模型校验失败(阶段, 最多轮次, 最后原因)
  }

  private async 占用名额(): Promise<void> {
    let 上限 = this.连接.最大并发
    if (上限 === undefined) return
    if (this.在途数 < 上限) {
      this.在途数++
      return
    }
    await new Promise<void>((唤醒) => this.等待队列.push(唤醒))
  }

  /** 有请求在排队时把名额直接交给队首，否则归还名额。 */
  private 释放名额(): void {
    if (this.连接.最大并发 === undefined) return
    let 下一个 = this.等待队列.shift()
    if (下一个 === undefined) this.在途数--
    else 下一个()
  }

  public 获得记录(): readonly 模型调用记录[] {
    return [...this.记录列表]
  }
}

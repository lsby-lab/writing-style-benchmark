import { 从文本提取结果, 校验并复制额外请求参数, 流式请求, type 消息 } from '@lsby/ai-call'
import OpenAI from 'openai'
import { z } from 'zod'
import type { 模型调用器, 模型调用选项 } from '../model/pipeline/pipeline-node.js'

export type 模型连接参数 = Readonly<{
  baseUrl: string
  apiKey: string
  model: string
  支持温度?: boolean | undefined
  支持JSON模式?: boolean | undefined
  附加请求参数?: Readonly<Record<string, unknown>> | undefined
  最大并发?: number | undefined
}>

export type 模型调用记录 = Readonly<{
  阶段: string
  轮次: number
  耗时毫秒: number
  输入token: number
  输出token: number
  校验错误: string | null
  原始输出: string | null
}>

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

/**
 * JSON 模型调用器基于 @lsby/ai-call 发起受控请求，并在外部执行 Zod 校验与反馈修正循环。
 * 里面维护了 OpenAI 客户端、请求参数配置与调用轨迹记录。
 * 可以通过它向大模型发起结构化 JSON 调用，并在校验失败时自动把错误原因喂回给模型修正。
 */
export class JSON模型调用器 implements 模型调用器 {
  private readonly 连接: 模型连接参数
  private readonly 客户端: OpenAI
  private readonly 默认温度: number
  private readonly 默认最多轮次: number
  private readonly 记录列表: 模型调用记录[] = []

  public constructor(连接: 模型连接参数, 默认: { 温度: number; 最多轮次: number }) {
    this.连接 = 连接
    this.默认温度 = 默认.温度
    this.默认最多轮次 = 默认.最多轮次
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
    let 消息列表: 消息[] = [
      { role: 'system', content: `${系统提示}\n只输出一个合法 JSON 对象，不要包含 Markdown 代码块或多余解释。` },
      { role: 'user', content: `${用户提示}\nJSON 协议只说明字段和可选值，不要在回答中复述协议本身。` },
    ]
    let 额外参数 = this.构造额外参数()
    let 最后原因 = ''

    for (let 轮次 = 1; 轮次 <= 最多轮次; 轮次++) {
      let 开始 = Date.now()
      let 结果 = await 流式请求({
        openai客户端: this.客户端,
        模型名称: this.连接.model,
        消息列表,
        是否支持函数调用: false,
        是否使用引导前缀: false,
        温度: this.连接.支持温度 === false ? undefined : (选项?.温度 ?? this.默认温度),
        额外请求参数: 额外参数,
      })

      let 原始 = 结果.原始完整文本
      let 输入token = 结果.用量.输入token数 ?? 0
      let 输出token = 结果.用量.输出token数 ?? 0
      try {
        let 提取对象 = 从文本提取结果(结果.完整文本, z.unknown())
        if (提取对象 === null) throw new Error('回复中未找到有效的 JSON 对象')
        let 校验后 = schema.parse(提取对象)
        this.记录列表.push({
          阶段,
          轮次,
          耗时毫秒: Date.now() - 开始,
          输入token,
          输出token,
          校验错误: null,
          原始输出: null,
        })
        return 校验后
      } catch (错误) {
        最后原因 = 错误 instanceof Error ? 错误.message : String(错误)
        this.记录列表.push({
          阶段,
          轮次,
          耗时毫秒: Date.now() - 开始,
          输入token,
          输出token,
          校验错误: 最后原因,
          原始输出: 原始,
        })
        消息列表.push(
          { role: 'assistant', content: 原始 },
          { role: 'user', content: `输出未通过校验：${最后原因}\n请直接输出修正后的完整 JSON 对象。` },
        )
      }
    }

    throw new 模型校验失败(阶段, 最多轮次, 最后原因)
  }

  public 获得记录(): readonly 模型调用记录[] {
    return Object.freeze([...this.记录列表])
  }

  private 构造额外参数(): Record<string, unknown> | undefined {
    let 合并: Record<string, unknown> = {
      ...(this.连接.支持JSON模式 === false ? {} : { response_format: { type: 'json_object' } }),
      ...this.连接.附加请求参数,
    }
    return Object.keys(合并).length === 0 ? undefined : 校验并复制额外请求参数(合并)
  }
}

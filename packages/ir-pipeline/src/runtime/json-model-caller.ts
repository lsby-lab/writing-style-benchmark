import { 从文本提取结果, 校验并复制额外请求参数, 流式请求, type 流式请求事件, type 消息 } from '@lsby/ai-call'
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
  最多重试次数?: number | undefined
  日志?: ((信息: string) => void) | undefined
}>

export type 对话消息 = Readonly<{
  角色: 'system' | 'user' | 'assistant'
  内容: string
  时间: string
  附加说明?: string | undefined
}>

export type 模型对话记录 = Readonly<{
  序号: number
  阶段: string
  开始时间: string
  结束时间: string | null
  状态: '进行中' | '完成' | '失败'
  总耗时毫秒: number
  输入token: number
  输出token: number
  消息列表: readonly 对话消息[]
}>

export type 作答请求 = Readonly<{
  阶段: string
  /** 同一个问题的第几次作答；大于 1 表示上次的回答没有通过校验。 */
  轮次: number
  /** 自上次作答以来新增的消息；作答方需自行记住之前的内容。 */
  新消息: readonly Readonly<{ 角色: 'system' | 'user'; 内容: string }>[]
}>

/** 不连接模型接口，把每次提问交给调用方作答，返回回答原文。 */
export type 外部作答 = Readonly<{
  作答: (请求: 作答请求) => Promise<string>
  日志?: ((信息: string) => void) | undefined
}>

export type 模型来源 = 模型连接参数 | 外部作答

type 模型回复 = Readonly<{ 原始文本: string; 文本: string; 输入token: number; 输出token: number }>

export type 模型对话会话 = Readonly<{
  提问JSON: <T>(用户提示: string, schema: z.ZodType<T>, 选项?: 模型调用选项, 阶段标签?: string) => Promise<T>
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
 * JSON 模型调用器基于 @lsby/ai-call 发起受控请求，或把提问交给外部作答，并在外部执行 Zod 校验与反馈修正循环。
 * 并发控制与传输层重试由底层 @lsby/ai-call 统一负责，此处只透传配置并记录进度日志。
 */
export class JSON模型调用器 implements 模型调用器 {
  public static 创建客户端(连接: 模型连接参数): OpenAI {
    return new OpenAI({
      baseURL: 连接.baseUrl,
      apiKey: 连接.apiKey === '' ? 'unused' : 连接.apiKey,
      dangerouslyAllowBrowser: true,
    })
  }
  private readonly 来源: 模型来源
  private readonly 客户端: OpenAI | undefined
  private readonly 默认温度: number
  private readonly 默认最多轮次: number
  private readonly 输出日志: (信息: string) => void
  private readonly 对话更新回调: ((对话: 模型对话记录) => void) | undefined
  private readonly 分配序号: () => number
  private readonly 共享会话: 模型对话会话 | undefined
  private readonly 对话列表: 模型对话记录[] = []

  public constructor(
    来源: 模型来源,
    默认: {
      温度: number
      最多轮次: number
      客户端?: OpenAI | undefined
      对话更新回调?: ((对话: 模型对话记录) => void) | undefined
      分配序号?: (() => number) | undefined
      共享会话?: 模型对话会话 | undefined
    },
  ) {
    this.来源 = 来源
    this.默认温度 = 默认.温度
    this.默认最多轮次 = 默认.最多轮次
    this.输出日志 = 来源.日志 ?? ((信息: string): void => console.error(信息))
    this.对话更新回调 = 默认.对话更新回调
    this.分配序号 = 默认.分配序号 ?? ((): number => this.对话列表.length + 1)
    this.共享会话 = 默认.共享会话
    this.客户端 = 默认.客户端 ?? ('作答' in 来源 ? undefined : JSON模型调用器.创建客户端(来源))
  }

  public async 调用JSON<T>(
    阶段: string,
    系统提示: string,
    用户提示: string,
    schema: z.ZodType<T>,
    选项?: 模型调用选项,
  ): Promise<T> {
    if (this.共享会话 !== undefined) {
      let 合并提示 = [`【当前步骤：${阶段}】`, `角色要求：${系统提示}`, '', 用户提示].join('\n')
      let 本方选项 = { 温度: 选项?.温度 ?? this.默认温度, 最多轮次: 选项?.最多轮次 ?? this.默认最多轮次 }
      return this.共享会话.提问JSON(合并提示, schema, 本方选项, 阶段)
    }
    let 会话 = this.创建会话(阶段, 系统提示)
    return 会话.提问JSON(用户提示, schema, 选项)
  }

  /** 创建一个支持多轮连续追问的 JSON 对话会话，所有轮次共享同一份上下文并实时同步到同一对话记录。 */
  public 创建会话(阶段: string, 系统提示: string): 模型对话会话 {
    let 系统内容 = `${系统提示}\n只输出一个合法 JSON 对象，不要包含 Markdown 代码块或多余解释。`
    let 消息列表: 消息[] = [{ role: 'system', content: 系统内容 }]
    let 序号 = this.分配序号()
    let 对话开始 = Date.now()
    let 对话开始时间 = new Date(对话开始).toISOString()
    let 累计输入token = 0
    let 累计输出token = 0
    let 聊天记录: 对话消息[] = [{ 角色: 'system', 内容: 系统内容, 时间: 对话开始时间 }]
    let 提问次数 = 0
    let 新消息: 作答请求['新消息'][number][] = [{ 角色: 'system', 内容: 系统内容 }]

    let 同步对话 = (状态: 模型对话记录['状态'], 结束时间: string | null = null): 模型对话记录 => {
      let 快照: 模型对话记录 = {
        序号,
        阶段,
        开始时间: 对话开始时间,
        结束时间,
        状态,
        总耗时毫秒: Date.now() - 对话开始,
        输入token: 累计输入token,
        输出token: 累计输出token,
        消息列表: Object.freeze([...聊天记录]),
      }
      let 已有索引 = this.对话列表.findIndex((项) => 项.序号 === 序号)
      if (已有索引 >= 0) this.对话列表[已有索引] = 快照
      else this.对话列表.push(快照)
      this.对话更新回调?.(快照)
      return 快照
    }

    同步对话('进行中')

    let 提问JSON = async <T>(
      用户提示: string,
      schema: z.ZodType<T>,
      选项?: 模型调用选项,
      阶段标签?: string,
    ): Promise<T> => {
      提问次数++
      let 当前提问 = 提问次数
      let 最多轮次 = 选项?.最多轮次 ?? this.默认最多轮次
      let 用户内容 = `${用户提示}\nJSON 协议只说明字段和可选值，不要在回答中复述协议本身。`
      let 提问时间 = new Date().toISOString()
      消息列表.push({ role: 'user', content: 用户内容 })
      新消息.push({ 角色: 'user', 内容: 用户内容 })
      let 纠错起点 = 消息列表.length
      聊天记录.push({
        角色: 'user',
        内容: 用户内容,
        时间: 提问时间,
        ...(阶段标签 !== undefined
          ? { 附加说明: `第 ${String(当前提问)} 步：${阶段标签}` }
          : 当前提问 > 1
            ? { 附加说明: `第 ${String(当前提问)} 次追问` }
            : {}),
      })
      同步对话('进行中')

      let 最后原因 = ''
      for (let 轮次 = 1; 轮次 <= 最多轮次; 轮次++) {
        let 开始 = Date.now()
        let 轮次标签 = 阶段标签 ?? (当前提问 > 1 ? `${阶段}#${String(当前提问)}` : 阶段)
        this.输出日志(`[模型] 开始 ${轮次标签} (第 ${String(轮次)}/${String(最多轮次)} 轮)`)
        let 待作答 = 新消息
        新消息 = []
        let 结果 = await this.取得回复(消息列表, { 阶段: 轮次标签, 轮次, 新消息: 待作答 }, 选项?.温度 ?? this.默认温度)

        let 结束 = Date.now()
        let 结束时间 = new Date(结束).toISOString()
        let { 原始文本: 原始, 输入token, 输出token } = 结果
        累计输入token += 输入token
        累计输出token += 输出token
        let 耗时秒 = ((结束 - 开始) / 1000).toFixed(1)

        聊天记录.push({
          角色: 'assistant',
          内容: 原始,
          时间: 结束时间,
          附加说明: `第 ${String(当前提问)} 次提问-第 ${String(轮次)} 轮 (${耗时秒}s, in=${String(输入token)}, out=${String(输出token)})`,
        })

        try {
          let 提取对象 = 从文本提取结果(结果.文本, z.unknown())
          if (提取对象 === null) throw new Error('回复中未找到有效的 JSON 对象')
          let 校验后 = schema.parse(提取对象)
          // 后续提问只需要最终答案；未通过校验的草稿与纠错往来仍保留在聊天记录中。
          消息列表.splice(纠错起点)
          消息列表.push({ role: 'assistant', content: 原始 })
          同步对话('完成', 结束时间)
          this.输出日志(`[模型] 完成 ${轮次标签} (${耗时秒}s, in=${String(输入token)}, out=${String(输出token)})`)
          return 校验后
        } catch (错误) {
          最后原因 = 错误 instanceof Error ? 错误.message : String(错误)
          let 纠错内容 = `输出未通过校验：${最后原因}\n请直接输出修正后的完整 JSON 对象。`
          聊天记录.push({ 角色: 'user', 内容: 纠错内容, 时间: 结束时间, 附加说明: `第 ${String(轮次)} 轮校验未通过` })
          同步对话(轮次 === 最多轮次 ? '失败' : '进行中', 轮次 === 最多轮次 ? 结束时间 : null)
          this.输出日志(`[模型] 校验未通过 ${轮次标签} (第 ${String(轮次)} 轮, ${耗时秒}s): ${最后原因}`)
          消息列表.push({ role: 'assistant', content: 原始 }, { role: 'user', content: 纠错内容 })
          新消息.push({ 角色: 'user', 内容: 纠错内容 })
        }
      }

      throw new 模型校验失败(阶段, 最多轮次, 最后原因)
    }

    return { 提问JSON }
  }

  public 获得记录(): readonly 模型对话记录[] {
    return Object.freeze([...this.对话列表])
  }

  private async 取得回复(消息列表: 消息[], 请求: 作答请求, 温度: number): Promise<模型回复> {
    let 来源 = this.来源
    if ('作答' in 来源) {
      let 文本 = await 来源.作答(请求)
      return { 原始文本: 文本, 文本, 输入token: 0, 输出token: 0 }
    }
    if (this.客户端 === undefined) throw new Error('缺少模型客户端')
    let 结果 = await 流式请求({
      openai客户端: this.客户端,
      模型名称: 来源.model,
      消息列表,
      是否支持函数调用: false,
      是否使用引导前缀: false,
      温度: 来源.支持温度 === false ? undefined : 温度,
      最大并发: 来源.最大并发,
      最多重试次数: 来源.最多重试次数,
      额外请求参数: this.构造额外参数(来源),
      回调: async (事件: 流式请求事件): Promise<void> => {
        if (事件.类型 === '重试') {
          this.输出日志(`[模型] 传输重试 ${请求.阶段} (第 ${String(事件.次数)} 次): ${事件.原因}`)
        }
      },
    })
    return {
      原始文本: 结果.原始完整文本,
      文本: 结果.完整文本,
      输入token: 结果.用量.输入token数 ?? 0,
      输出token: 结果.用量.输出token数 ?? 0,
    }
  }

  private 构造额外参数(连接: 模型连接参数): Record<string, unknown> | undefined {
    let 合并: Record<string, unknown> = {
      ...(连接.支持JSON模式 === false ? {} : { response_format: { type: 'json_object' } }),
      ...连接.附加请求参数,
    }
    return Object.keys(合并).length === 0 ? undefined : 校验并复制额外请求参数(合并)
  }
}

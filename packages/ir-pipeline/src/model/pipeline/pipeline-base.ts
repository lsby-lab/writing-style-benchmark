import { jsonrepair } from 'jsonrepair'
import OpenAI from 'openai'
import { z } from 'zod'
import { 正文结构Schema } from '../ir/body-candidate.js'
import { 叠加IR, 导出IR快照, type 基础IR, type 完整IR } from '../ir/ir.js'
import { 规划错误 } from '../ir/plan-errors.js'
import {
  脱敏流水线配置,
  风格参数Schema,
  type IR流水线配置,
  type 可序列化IR流水线配置,
  type 风格参数配置,
} from '../runtime/config.js'
import type { 模型调用记录, 流水线调试详情, 理论执行轨迹 } from '../runtime/debug-types.js'
import type { 模型调用器, 模型调用选项, 语言学理论 } from '../theories/type/theory-types.js'
import { 构造基础IR } from './ir-planner.js'

export type IR写作输入 = {
  写作任务: string
  记录目录?: string | undefined
  题目: { kind: 'article' | 'rewrite' | 'dialogue' }
}

export type 流水线运行状态 = {
  模型调用器: 模型调用器
  风格: 风格参数配置
  题目类型: 'article' | 'rewrite' | 'dialogue'
  提示任务: string
  模型调用列表: 模型调用记录[]
  理论轨迹列表: 理论执行轨迹[]
  最终IR快照: unknown
  渲染清单: string
  最佳正文: string | null
}

let 局部替换Schema = z
  .object({ 替换列表: z.array(z.object({ 旧文本: z.string().min(1), 新文本: z.string() }).strict()).min(1) })
  .strict()

function 清理JSON围栏(文本: string): string {
  return 文本
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim()
}

function 提取并修复JSON(文本: string): unknown {
  let 清理 = 清理JSON围栏(文本)
  try {
    return JSON.parse(清理) as unknown
  } catch {
    let 匹配 = /\{[\s\S]*\}/.exec(清理)
    let 候选 = 匹配 !== null ? 匹配[0] : 清理
    return JSON.parse(jsonrepair(候选)) as unknown
  }
}

function 格式化草稿文本(文本: string, 解析值?: unknown): string {
  if (解析值 !== undefined) return JSON.stringify(解析值, null, 2)
  try {
    return JSON.stringify(提取并修复JSON(文本), null, 2)
  } catch {
    return 清理JSON围栏(文本)
  }
}

function 应用局部替换(草稿: string, 替换列表: ReadonlyArray<{ 旧文本: string; 新文本: string }>): string {
  let 当前 = 草稿
  for (let 项 of 替换列表) {
    let 首次位置 = 当前.indexOf(项.旧文本)
    if (首次位置 === -1) {
      throw new Error(`局部替换失败：未在当前 JSON 草稿中找到旧文本：${JSON.stringify(项.旧文本)}`)
    }
    if (当前.indexOf(项.旧文本, 首次位置 + 项.旧文本.length) !== -1) {
      throw new Error(
        `局部替换失败：旧文本在当前 JSON 草稿中出现多次，请提供更多上下文使其唯一：${JSON.stringify(项.旧文本)}`,
      )
    }
    当前 = `${当前.slice(0, 首次位置)}${项.新文本}${当前.slice(首次位置 + 项.旧文本.length)}`
  }
  return 当前
}

function 构造重试提示(错误: unknown, 错误信息: string, 当前草稿: string): string {
  let 问题说明 =
    错误 instanceof 规划错误
      ? `规划违反领域约束。请根据每条问题的位置、原因和合法参照建议修复：\n${错误信息}`
      : `JSON 校验失败：\n${错误信息}`
  return [
    问题说明,
    `当前完整 JSON 草稿：\n${当前草稿}`,
    '为避免长 JSON 全量重写引入新错误，请优先输出局部替换 JSON（仅返回需要修改的片段）：',
    '{"替换列表":[{"旧文本":"当前草稿中唯一精确匹配的片段","新文本":"替换后的文本"}]}',
    '要求：每条「旧文本」必须在当前草稿中唯一精确匹配；若改动过大或草稿结构损坏无法局部替换，也可直接输出修复后的完整目标 JSON。',
  ].join('\n\n')
}

/** 构造全篇正文直出阶段的用户提示词，供流水线与反向委托会话共用。 */
export function 构造全篇正文提示(清单: string, 任务: string, 风格: 风格参数配置, 例句提示 = ''): string {
  let 标题规则 = 风格.排版与修辞.输出标题 ? '标题独占单行。' : '标题字段仅作结构占位，正文中不要强行加入标题。'
  return [
    `目标人设与风格：${JSON.stringify(风格)}`,
    `依照话语片段顺序一次写完整篇，各片段独立返回对应正文，${标题规则}短回望须表达转换，写完后回到主参照。`,
    '维持每次提及的参与者、处所、否定和假设，区分正在等待、预期发生和已经发生。在已有命题事实的基础上，围绕已有信息自然展开以落实各片段目标字数；不得虚构未发生的独立事件或篡改已有事实。',
    '严格遵循各提及的评价密度、介入方式与语域倾向展开行文。',
    `原始任务：${任务}`,
    清单,
    ...(例句提示 !== '' ? [例句提示] : []),
    `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(正文结构Schema))}`,
  ].join('\n')
}

/**
 * IR流水线基类是纯粹的执行基础设施：
 * 提供模型客户端、受控 JSON 调用、理论执行与轨迹记录辅助，以及调试落盘。
 * 具体流水线策略在 `执行策略` 中自由编排各理论与渲染方式。
 */
export abstract class IR流水线基类 {
  public abstract readonly 名称: string
  public abstract readonly 说明: string
  public readonly 配置: 可序列化IR流水线配置
  protected readonly 完整配置: IR流水线配置

  public constructor(配置: IR流水线配置) {
    this.完整配置 = { ...配置, 风格参数: 风格参数Schema.parse(配置.风格参数) }
    this.配置 = 脱敏流水线配置(this.完整配置)
  }

  public async 生成正文(输入: IR写作输入): Promise<string> {
    let 模型配置 = this.完整配置.模型
    if (模型配置 === undefined) {
      throw new Error('直接调用流水线生成正文时必须显式提供模型配置')
    }
    let 开始时间戳 = Date.now()
    let 开始时间 = new Date(开始时间戳).toISOString()
    let 客户端 = new OpenAI({ apiKey: 模型配置.密钥, baseURL: 模型配置.地址, dangerouslyAllowBrowser: true })
    let 模型名称 = 模型配置.模型
    let 状态 = this.初始化运行状态(输入)
    状态.模型调用器 = {
      调用JSON: <T>(
        阶段: string,
        系统提示: string,
        用户提示: string,
        schema: z.ZodType<T>,
        选项?: 模型调用选项,
      ): Promise<T> =>
        this.通过OpenAI调用JSON(状态, 客户端, 模型名称, 模型配置, 阶段, 系统提示, 用户提示, schema, 选项),
    }
    let 捕获错误: string | undefined = undefined

    try {
      let 正文 = await this.执行策略(状态, 输入)
      状态.最佳正文 = 正文
      return 正文
    } catch (错误) {
      捕获错误 = 错误 instanceof Error ? 错误.message : String(错误)
      throw 错误
    } finally {
      await this.写入调试记录(输入, 状态, 开始时间, 开始时间戳, 捕获错误)
    }
  }

  /** 使用外部注入的模型调用器驱动流水线执行（如反向委托 MCP 状态机）。 */
  public async 用调用器生成正文(输入: IR写作输入, 模型调用器: 模型调用器): Promise<string> {
    let 状态 = this.初始化运行状态(输入, 模型调用器)
    let 正文 = await this.执行策略(状态, 输入)
    状态.最佳正文 = 正文
    return 正文
  }

  protected abstract 执行策略(状态: 流水线运行状态, 输入: IR写作输入): Promise<string>

  /** 构造流水线起点的基础 IR。 */
  protected 创建基础IR(状态: 流水线运行状态, 输入: IR写作输入): 基础IR {
    return 构造基础IR({ 原始任务: 输入.写作任务, 提示任务: 状态.提示任务, 题目类型: 状态.题目类型, 风格: 状态.风格 })
  }

  /** 执行单个平权理论，记录耗时轨迹并返回叠加后的新 IR（行多态保持类型精确）。 */
  protected async 应用理论<
    前置需求 extends Record<string, unknown>,
    新增产出 extends Record<string, unknown>,
    当前IR extends 前置需求,
  >(
    状态: 流水线运行状态,
    ir: 当前IR,
    理论: 语言学理论<前置需求, 新增产出>,
  ): Promise<Omit<当前IR, keyof 新增产出> & 新增产出> {
    let 开始 = Date.now()
    let 产出 = await 理论.应用(ir)
    状态.理论轨迹列表.push({ 理论名称: 理论.名称, 耗时毫秒: Date.now() - 开始 })
    return 叠加IR(ir, 产出)
  }

  protected 记录IR快照(状态: 流水线运行状态, ir: Partial<完整IR> & 基础IR): void {
    状态.最终IR快照 = 导出IR快照(ir)
  }

  protected 获得渲染调用选项(): 模型调用选项 {
    if (this.完整配置.模型 === undefined) return {}
    return { 温度: this.完整配置.模型.渲染温度, 最多轮次: this.完整配置.模型.渲染最多轮次 }
  }

  protected async 调用JSON<T>(
    状态: 流水线运行状态,
    阶段: string,
    系统提示: string,
    用户提示: string,
    schema: z.ZodType<T>,
    选项: 模型调用选项 = {},
  ): Promise<T> {
    return await 状态.模型调用器.调用JSON(阶段, 系统提示, 用户提示, schema, 选项)
  }

  private async 通过OpenAI调用JSON<T>(
    状态: 流水线运行状态,
    客户端: OpenAI,
    模型名称: string,
    模型配置: NonNullable<IR流水线配置['模型']>,
    阶段: string,
    系统提示: string,
    用户提示: string,
    schema: z.ZodType<T>,
    选项: 模型调用选项 = {},
  ): Promise<T> {
    let 温度 = 选项.温度 ?? 模型配置.规划温度
    let 最多轮次 = 选项.最多轮次 ?? 模型配置.规划最多轮次
    let 消息列表: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: `${系统提示}\n请严格只输出合法 JSON，不要包含 Markdown 代码块或多余解释。` },
      { role: 'user', content: 用户提示 },
    ]
    let 最后错误: unknown = null
    let 当前草稿: string | null = null
    let 支持温度 = 模型配置.支持温度
    let 支持JSON模式 = 模型配置.支持JSON模式
    for (let 尝试 = 0; 尝试 < 最多轮次; 尝试++) {
      let 输入快照 = 消息列表.map((m) => ({ ...m }))
      let 请求参数: Record<string, unknown> = {
        ...(支持温度 ? { temperature: 温度 } : {}),
        ...(支持JSON模式 ? { response_format: { type: 'json_object' as const } } : {}),
      }
      let 开始毫秒 = Date.now()
      process.stderr.write(`[ir-pipeline] -> ${阶段} (第 ${尝试 + 1}/${最多轮次} 轮, 模型=${模型名称})\n`)
      let 响应 = await 客户端.chat.completions.create({
        model: 模型名称,
        ...(支持温度 ? { temperature: 温度 } : {}),
        ...(支持JSON模式 ? { response_format: { type: 'json_object' as const } } : {}),
        messages: 消息列表,
      })
      let 耗时毫秒 = Date.now() - 开始毫秒
      let 文本 = 响应.choices[0]?.message.content?.trim() ?? ''
      let 结束原因 = 响应.choices[0]?.finish_reason ?? null
      let 用量 = 响应.usage ?? null
      process.stderr.write(
        `[ir-pipeline] <- ${阶段} (第 ${尝试 + 1} 轮, 实际模型=${响应.model}, 耗时=${耗时毫秒}ms, finish=${结束原因 ?? 'null'})\n`,
      )
      try {
        if (结束原因 === 'length') throw new Error(`${阶段}：模型输出被截断（length），本次结果作废，不重复相同请求`)
        let 原始JSON = 提取并修复JSON(文本)
        let 局部替换 = 当前草稿 !== null ? 局部替换Schema.safeParse(原始JSON) : null
        let 目标JSON = 原始JSON
        if (局部替换 !== null && 局部替换.success && 当前草稿 !== null) {
          let 替换后文本 = 应用局部替换(当前草稿, 局部替换.data.替换列表)
          当前草稿 = 格式化草稿文本(替换后文本)
          目标JSON = 提取并修复JSON(替换后文本)
        } else {
          当前草稿 = 格式化草稿文本(文本, 原始JSON)
        }
        let 解析值 = schema.parse(目标JSON)
        状态.模型调用列表.push({
          阶段,
          轮次: 尝试 + 1,
          模型: 模型名称,
          请求参数,
          输入消息: 输入快照,
          原始输出: 文本,
          耗时毫秒,
          结束原因,
          用量,
        })
        return 解析值
      } catch (错误) {
        let 错误信息 =
          错误 instanceof 规划错误
            ? JSON.stringify(错误.问题列表, null, 2)
            : 错误 instanceof Error
              ? 错误.message
              : String(错误)
        process.stderr.write(`[ir-pipeline] !! ${阶段} (第 ${尝试 + 1} 轮) 失败: ${错误信息}\n`)
        最后错误 = 错误
        if (当前草稿 === null) {
          当前草稿 = 格式化草稿文本(文本)
        }
        状态.模型调用列表.push({
          阶段,
          轮次: 尝试 + 1,
          模型: 模型名称,
          请求参数,
          输入消息: 输入快照,
          原始输出: 文本,
          耗时毫秒,
          结束原因,
          用量,
          解析错误: 错误信息,
        })
        if (结束原因 === 'length') throw 错误
        消息列表.push({ role: 'assistant', content: 文本 })
        消息列表.push({ role: 'user', content: 构造重试提示(错误, 错误信息, 当前草稿) })
      }
    }
    throw 最后错误 instanceof Error ? 最后错误 : new Error(String(最后错误))
  }

  protected 构造正文提示(清单: string, 任务: string, 风格: 风格参数配置, 例句提示 = ''): string {
    return 构造全篇正文提示(清单, 任务, 风格, 例句提示)
  }

  private 初始化运行状态(输入: IR写作输入, 模型调用器?: 模型调用器): 流水线运行状态 {
    let 风格 = 风格参数Schema.parse(this.完整配置.风格参数)
    let 提示任务 = 输入.写作任务.trim()
    let 题目类型 = 输入.题目.kind
    let 状态: 流水线运行状态 = {
      模型调用器:
        模型调用器 ??
        ({
          调用JSON: (): Promise<never> => {
            throw new Error('未初始化模型调用器')
          },
        } satisfies 模型调用器),
      风格,
      题目类型,
      提示任务,
      模型调用列表: [],
      理论轨迹列表: [],
      最终IR快照: null,
      渲染清单: '',
      最佳正文: null,
    }
    return 状态
  }

  private async 写入调试记录(
    输入: IR写作输入,
    状态: 流水线运行状态,
    开始时间: string,
    开始时间戳: number,
    捕获错误: string | undefined,
  ): Promise<void> {
    let 模型配置 = this.完整配置.模型
    if (模型配置 === undefined) return
    let 结束时间戳 = Date.now()
    let 详情: 流水线调试详情 = {
      状态: 捕获错误 === undefined ? 'completed' : 'failed',
      开始时间,
      结束时间: new Date(结束时间戳).toISOString(),
      总耗时毫秒: 结束时间戳 - 开始时间戳,
      写作任务: 输入.写作任务,
      运行参数: {
        模型: {
          地址: 模型配置.地址,
          模型: 模型配置.模型,
          密钥已配置: 模型配置.密钥 !== '',
          是否支持函数调用: 模型配置.是否支持函数调用,
          支持温度: 模型配置.支持温度,
          支持JSON模式: 模型配置.支持JSON模式,
          规划温度: 模型配置.规划温度,
          渲染温度: 模型配置.渲染温度,
          规划最多轮次: 模型配置.规划最多轮次,
          渲染最多轮次: 模型配置.渲染最多轮次,
        },
        风格参数: 状态.风格,
      },
      理论轨迹列表: 状态.理论轨迹列表,
      最终IR快照: 状态.最终IR快照,
      渲染清单: 状态.渲染清单,
      最终正文: 状态.最佳正文,
      模型调用列表: 状态.模型调用列表,
      ...(捕获错误 !== undefined ? { 错误: 捕获错误 } : {}),
    }
    this.完整配置.调试回调?.(详情)
    if (输入.记录目录 !== undefined) {
      let { 保存流水线中间记录 } = await import('../runtime/recorder.js')
      await 保存流水线中间记录(输入.记录目录, 详情)
    }
  }
}

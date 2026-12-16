import { jsonrepair } from 'jsonrepair'
import OpenAI from 'openai'
import { z } from 'zod'
import { 生成实现, type 生成输入 } from '../../../../../base/generative.js'
import { 内容模型 } from '../domain/content-model.js'
import { 话语计划 } from '../domain/discourse-plan.js'
import { 形式化IR, type 话语实体 } from '../domain/ir.js'
import { 规划错误 } from '../domain/plan-errors.js'
import { 语用方案 } from '../domain/pragmatic-plan.js'
import { 内容传输Schema } from '../planning/content-schema.js'
import { 话语计划传输Schema } from '../planning/discourse-schema.js'
import { 构造内容规划提示, 构造话语规划提示, 构造语用规划提示 } from '../planning/planning-prompts.js'
import { 批量语用决策Schema } from '../planning/pragmatic-schema.js'
import { 正文结构Schema } from '../planning/realization-schema.js'
import {
  脱敏流水线配置,
  默认模型配置,
  默认风格参数,
  type IR流水线配置,
  type 可序列化IR流水线配置,
  type 风格参数配置,
} from '../runtime/config.js'
import type { 模型调用记录, 流水线节点轨迹, 流水线调试详情 } from '../runtime/debug-types.js'
import { 保存流水线中间记录 } from '../runtime/recorder.js'

export type 已注解产物 = { 内容: 内容模型; 话语: 话语计划; 已注解IR: 形式化IR }

export type 流水线运行状态 = {
  客户端: OpenAI
  模型名称: string
  风格: 风格参数配置
  题目类型: 'article' | 'rewrite' | 'dialogue'
  提示任务: string
  模型调用列表: 模型调用记录[]
  节点轨迹列表: 流水线节点轨迹[]
  内容记录: unknown
  初始IR记录: unknown
  话语计划记录: unknown
  语用决策: unknown
  最终注解快照: unknown
  渲染清单: string
  最佳正文: string | null
}

function 提取并修复JSON(文本: string): unknown {
  let 清理 = 文本
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim()
  try {
    return JSON.parse(清理) as unknown
  } catch {
    let 匹配 = /\{[\s\S]*\}/.exec(清理)
    let 候选 = 匹配 !== null ? 匹配[0] : 清理
    return JSON.parse(jsonrepair(候选)) as unknown
  }
}

function 移除任务字数要求(写作任务: string): string {
  return 写作任务
    .replace(/[，,]?\s*(?:正文|全文)?\s*\d+\s*[～~\-－—至到]\s*\d+\s*字[。.]?/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * IR流水线基类是纯粹的执行基础设施，负责初始化配置与客户端、
 * 封装带 JSON 修复重试的模型调用，以及统一的调试记录落盘。
 * 具体的规划步骤、理论组合与生成策略由各流水线子类自行编排。
 */
export abstract class IR流水线基类 extends 生成实现 {
  public abstract readonly 名称: string
  public abstract readonly 说明: string
  public override readonly 配置: 可序列化IR流水线配置
  protected readonly 完整配置: IR流水线配置

  public constructor(配置: IR流水线配置 = {}) {
    super()
    this.完整配置 = 配置
    this.配置 = 脱敏流水线配置(配置)
  }

  public async 生成正文(输入: 生成输入): Promise<string> {
    let 开始时间戳 = Date.now()
    let 开始时间 = new Date(开始时间戳).toISOString()
    let 状态 = this.初始化运行状态(输入)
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

  protected abstract 执行策略(状态: 流水线运行状态, 输入: 生成输入): Promise<string>

  /** 可选规划积木：执行内容规划、话语片段规划与语用理论注解，供需要的策略复用。 */
  protected async 构建已注解IR(状态: 流水线运行状态, 输入: 生成输入): Promise<已注解产物> {
    let 内容 = await this.调用JSON(
      状态.客户端,
      状态.模型名称,
      '事件内容规划',
      状态.模型调用列表,
      '你是形式语义规划器。构思事件与状态，维护身份、命题含义和明确的时间先后。',
      构造内容规划提示(状态.提示任务),
      内容传输Schema.transform((数据) => new 内容模型(数据)),
    )
    状态.内容记录 = 内容.导出快照()
    let 话语 = await this.调用JSON(
      状态.客户端,
      状态.模型名称,
      '话语片段规划',
      状态.模型调用列表,
      '你负责安排讲述顺序，在固定内容上组织具有时间参照的话语片段。',
      构造话语规划提示(状态.提示任务, 内容, 状态.风格),
      话语计划传输Schema.transform((数据) => new 话语计划(内容, 数据)),
    )
    状态.话语计划记录 = 话语.导出快照()

    let 说话人: 话语实体 = { key: 'speaker', 概念原型: 状态.风格.角色名称 ?? '说话人', 实体类别: '人称' }
    let 听话人: 话语实体 = { key: 'reader', 概念原型: 状态.风格.听话人称呼 ?? '读者', 实体类别: '人称' }
    let 初始IR = new 形式化IR({
      语境: {
        语场话题: 内容.获得核心话题(),
        语式媒介: 输入.写作任务.includes('对话') ? '即时对话' : '正式长文',
        说话人,
        听话人,
        权力差: 状态.风格.权力差,
        社交距离: 状态.风格.社交距离,
      },
      内容,
      话语,
    })
    状态.初始IR记录 = 初始IR.导出快照()

    let 方案 = await this.调用JSON(
      状态.客户端,
      状态.模型名称,
      '语用决策',
      状态.模型调用列表,
      '你是语用学与风格决策器，只输出每次提及的表达参数。',
      构造语用规划提示(内容, 话语, 状态.风格),
      批量语用决策Schema.transform((数据) => new 语用方案(初始IR, 数据, 状态.风格)),
    )
    状态.语用决策 = 方案.导出快照()
    let 已注解IR = await 初始IR.完成注解(方案.创建注解节点(), {
      节点完成回调: (轨迹): void => {
        状态.节点轨迹列表.push(轨迹)
      },
    })
    已注解IR.校验表达覆盖()
    状态.最终注解快照 = 已注解IR.导出快照()
    return { 内容, 话语, 已注解IR }
  }

  protected async 调用JSON<T>(
    客户端: OpenAI,
    模型: string,
    阶段: string,
    调用记录: 模型调用记录[],
    系统提示: string,
    用户提示: string,
    schema: z.ZodType<T>,
    选项: { 温度: number; 最多轮次: number } = { 温度: 0.3, 最多轮次: 3 },
  ): Promise<T> {
    let 消息列表: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: `${系统提示}\n请严格只输出合法 JSON，不要包含 Markdown 代码块或多余解释。` },
      { role: 'user', content: 用户提示 },
    ]
    let 最后错误: unknown = null
    let 支持温度 = this.完整配置.模型?.支持温度 ?? true
    let 支持JSON模式 = this.完整配置.模型?.支持JSON模式 ?? true
    for (let 尝试 = 0; 尝试 < 选项.最多轮次; 尝试++) {
      let 输入快照 = 消息列表.map((m) => ({ ...m }))
      let 请求参数: Record<string, unknown> = {
        ...(支持温度 ? { temperature: 选项.温度 } : {}),
        ...(支持JSON模式 ? { response_format: { type: 'json_object' as const } } : {}),
      }
      let 开始毫秒 = Date.now()
      let 响应 = await 客户端.chat.completions.create({
        model: 模型,
        ...(支持温度 ? { temperature: 选项.温度 } : {}),
        ...(支持JSON模式 ? { response_format: { type: 'json_object' as const } } : {}),
        messages: 消息列表,
      })
      let 耗时毫秒 = Date.now() - 开始毫秒
      let 文本 = 响应.choices[0]?.message.content?.trim() ?? ''
      let 结束原因 = 响应.choices[0]?.finish_reason ?? null
      let 用量 = 响应.usage ?? null
      try {
        if (结束原因 === 'length') throw new Error(`${阶段}：模型输出被截断（length），本次结果作废，不重复相同请求`)
        let 解析值 = schema.parse(提取并修复JSON(文本))
        调用记录.push({
          阶段,
          轮次: 尝试 + 1,
          模型,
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
        最后错误 = 错误
        调用记录.push({
          阶段,
          轮次: 尝试 + 1,
          模型,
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
        消息列表.push({
          role: 'user',
          content:
            错误 instanceof 规划错误
              ? `规划违反领域约束。请根据每条问题的位置、原因和合法参照建议重新组织计划，复核全部片段及回忆返回，输出符合 schema 的完整 JSON：\n${错误信息}`
              : `JSON 校验失败，请严格按 schema 修复后重新输出纯 JSON：\n${错误信息}`,
        })
      }
    }
    throw 最后错误 instanceof Error ? 最后错误 : new Error(String(最后错误))
  }

  protected 构造正文提示(清单: string, 任务: string, 风格: 风格参数配置): string {
    return [
      `目标人设与风格：${JSON.stringify(风格)}`,
      '依照话语片段顺序一次写完整篇，各片段独立返回对应正文，标题独占单行。短回望须表达转换，写完后回到主参照。',
      '维持每次提及的参与者、处所、否定和假设，区分正在等待、预期发生和已经发生。措辞、断句和比喻可自由展开，实际发生或完成须有内容依据。',
      `原始任务：${任务}`,
      清单,
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(正文结构Schema))}`,
    ].join('\n')
  }

  private 初始化运行状态(输入: 生成输入): 流水线运行状态 {
    let 模型配置 = this.完整配置.模型 ?? 默认模型配置
    let 风格 = this.完整配置.风格参数 ?? 默认风格参数
    let 提示任务 = 移除任务字数要求(输入.写作任务)
    let 题目类型 = 输入.题目?.kind ?? (输入.写作任务.includes('对话') ? 'dialogue' : 'article')
    let 客户端 = new OpenAI({ apiKey: 模型配置.密钥, baseURL: 模型配置.地址 })
    return {
      客户端,
      模型名称: 模型配置.模型,
      风格,
      题目类型,
      提示任务,
      模型调用列表: [],
      节点轨迹列表: [],
      内容记录: null,
      初始IR记录: null,
      话语计划记录: null,
      语用决策: null,
      最终注解快照: null,
      渲染清单: '',
      最佳正文: null,
    }
  }

  private async 写入调试记录(
    输入: 生成输入,
    状态: 流水线运行状态,
    开始时间: string,
    开始时间戳: number,
    捕获错误: string | undefined,
  ): Promise<void> {
    let 模型配置 = this.完整配置.模型 ?? 默认模型配置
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
          ...(模型配置.是否支持函数调用 !== undefined ? { 是否支持函数调用: 模型配置.是否支持函数调用 } : {}),
          ...(模型配置.支持温度 !== undefined ? { 支持温度: 模型配置.支持温度 } : {}),
          ...(模型配置.支持JSON模式 !== undefined ? { 支持JSON模式: 模型配置.支持JSON模式 } : {}),
        },
        风格参数: 状态.风格,
      },
      内容记录: 状态.内容记录,
      初始IR记录: 状态.初始IR记录,
      话语计划: 状态.话语计划记录,
      语用决策: 状态.语用决策,
      节点轨迹列表: 状态.节点轨迹列表,
      最终注解快照: 状态.最终注解快照,
      渲染清单: 状态.渲染清单,
      最终正文: 状态.最佳正文,
      模型调用列表: 状态.模型调用列表,
      ...(捕获错误 !== undefined ? { 错误: 捕获错误 } : {}),
    }
    this.完整配置.调试回调?.(详情)
    if (输入.记录目录 !== undefined) {
      await 保存流水线中间记录(输入.记录目录, 详情)
    }
  }
}

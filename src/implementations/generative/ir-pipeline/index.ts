import { 语言形式生成目标 } from '@lsby/lens-box-language-form-lens'
import { jsonrepair } from 'jsonrepair'
import OpenAI from 'openai'
import type { z } from 'zod'
import { 生成实现, type 生成输入 } from '../../../base/generative.js'
import { 内容模型 } from './model/domain/content-model.js'
import { 话语计划 } from './model/domain/discourse-plan.js'
import { 形式化IR, type 话语实体 } from './model/domain/ir.js'
import { 语用方案 } from './model/domain/pragmatic-plan.js'
import { 内容传输Schema } from './model/planning/content-schema.js'
import { 话语计划传输Schema } from './model/planning/discourse-schema.js'
import { 构造内容规划提示, 构造话语规划提示, 构造语用规划提示 } from './model/planning/planning-prompts.js'
import { 批量语用决策Schema } from './model/planning/pragmatic-schema.js'
import { 生成候选集 } from './model/realization/candidates.js'
import { 编译IR渲染清单 } from './model/realization/render-manifest.js'
import {
  脱敏流水线配置,
  默认模型配置,
  默认风格参数,
  type IR流水线模型配置,
  type IR流水线配置,
  type 可序列化IR流水线配置,
  type 风格参数配置,
} from './model/runtime/config.js'
import type { 候选评估详情, 模型调用记录, 流水线节点轨迹, 流水线调试详情 } from './model/runtime/debug-types.js'
import { 保存流水线中间记录 } from './model/runtime/recorder.js'

export type {
  IR流水线模型配置,
  IR流水线配置,
  候选评估详情,
  可序列化IR流水线配置,
  模型调用记录,
  流水线节点轨迹,
  流水线调试详情,
  风格参数配置,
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

function 提取字数要求(写作任务: string): { 最小字数: number; 最大字数: number } | null {
  let 匹配 = /(\d+)\s*[～~\-－—至到]\s*(\d+)\s*字/.exec(写作任务)
  if (匹配 === null) return null
  let 最小字数 = Number(匹配[1])
  let 最大字数 = Number(匹配[2])
  if (Number.isFinite(最小字数) === false || Number.isFinite(最大字数) === false || 最小字数 <= 0) return null
  return { 最小字数, 最大字数: Math.max(最小字数, 最大字数) }
}

/**
 * IR流水线实现是一种以内容、话语和表达方案共同完成写作的参测方案。
 * 它保存模型与风格配置，协调规划、注解和候选生成，并为每次运行导出中间记录。
 */
export class IR流水线实现 extends 生成实现 {
  public readonly 名称 = 'ir-pipeline'
  public readonly 说明 = '无参考独立生成方案：规划事件身份与时间先后，组织话语片段，再按提及注解并筛选正文。'
  public override readonly 配置: 可序列化IR流水线配置

  private readonly 完整配置: IR流水线配置

  public constructor(配置: IR流水线配置 = {}) {
    super()
    this.完整配置 = 配置
    this.配置 = 脱敏流水线配置(配置)
  }

  private async 调用JSON<T>(
    客户端: OpenAI,
    模型: string,
    阶段: string,
    调用记录: 模型调用记录[],
    系统提示: string,
    用户提示: string,
    schema: z.ZodType<T>,
  ): Promise<T> {
    let 消息列表: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: `${系统提示}\n请严格只输出合法 JSON，不要包含 Markdown 代码块或多余解释。` },
      { role: 'user', content: 用户提示 },
    ]
    let 最后错误: unknown = null
    let 支持温度 = this.完整配置.模型?.支持温度 ?? true
    let 支持JSON模式 = this.完整配置.模型?.支持JSON模式 ?? true
    for (let 尝试 = 0; 尝试 < 3; 尝试++) {
      let 输入快照 = 消息列表.map((m) => ({ ...m }))
      let 请求参数: Record<string, unknown> = {
        ...(支持温度 ? { temperature: 0.3 } : {}),
        ...(支持JSON模式 ? { response_format: { type: 'json_object' as const } } : {}),
      }
      let 开始毫秒 = Date.now()
      let 响应 = await 客户端.chat.completions.create({
        model: 模型,
        ...(支持温度 ? { temperature: 0.3 } : {}),
        ...(支持JSON模式 ? { response_format: { type: 'json_object' as const } } : {}),
        messages: 消息列表,
      })
      let 耗时毫秒 = Date.now() - 开始毫秒
      let 文本 = 响应.choices[0]?.message.content?.trim() ?? ''
      let 结束原因 = 响应.choices[0]?.finish_reason ?? null
      let 用量 = 响应.usage ?? null
      try {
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
        let 错误信息 = 错误 instanceof Error ? 错误.message : String(错误)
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
        消息列表.push({ role: 'assistant', content: 文本 })
        消息列表.push({ role: 'user', content: `JSON 校验失败，请严格按 schema 修复后重新输出纯 JSON：\n${错误信息}` })
      }
    }
    throw 最后错误 instanceof Error ? 最后错误 : new Error(String(最后错误))
  }

  public async 生成正文(输入: 生成输入): Promise<string> {
    let 开始时间戳 = Date.now()
    let 开始时间 = new Date(开始时间戳).toISOString()
    let 模型配置 = this.完整配置.模型 ?? 默认模型配置
    let 风格 = this.完整配置.风格参数 ?? 默认风格参数
    let 候选数量 = Math.max(1, this.完整配置.候选数量 ?? 3)
    let 字数要求 = 提取字数要求(输入.写作任务)
    let 客户端 = new OpenAI({ apiKey: 模型配置.密钥, baseURL: 模型配置.地址 })
    let 语言形式目标 = new 语言形式生成目标({
      句长倾向: 风格.句长倾向,
      停顿节奏倾向: 风格.停顿节奏倾向 ?? '短促句号利落',
      虚词密度倾向: 风格.虚词密度倾向 ?? '偏低',
    })

    let 模型调用列表: 模型调用记录[] = []
    let 节点轨迹列表: 流水线节点轨迹[] = []
    let 候选集 = new 生成候选集(语言形式目标, 字数要求, 风格.典型句长区间)
    let 内容记录: unknown = null
    let 初始IR记录: unknown = null
    let 话语计划记录: unknown = null
    let 语用决策: unknown = null
    let 最终注解快照: unknown = null
    let 渲染清单 = ''
    let 最佳候选序号: number | null = null
    let 最佳正文: string | null = null
    let 捕获错误: string | undefined = undefined

    try {
      let 内容 = await this.调用JSON(
        客户端,
        模型配置.模型,
        'Phase 1：事件内容规划',
        模型调用列表,
        '你是形式语义规划器。构思事件与状态，维护身份、命题含义和明确的时间先后。',
        构造内容规划提示(输入.写作任务),
        内容传输Schema.transform((数据) => new 内容模型(数据)),
      )
      内容记录 = 内容.导出快照()
      let 话语 = await this.调用JSON(
        客户端,
        模型配置.模型,
        'Phase 1b：话语片段规划',
        模型调用列表,
        '你负责安排讲述顺序，在固定内容上组织具有时间参照的话语片段。',
        构造话语规划提示(输入.写作任务, 内容, 风格),
        话语计划传输Schema.transform((数据) => new 话语计划(内容, 数据)),
      )
      话语计划记录 = 话语.导出快照()
      let 说话人: 话语实体 = { key: 'speaker', 概念原型: 风格.角色名称 ?? '说话人', 实体类别: '人称' }
      let 听话人: 话语实体 = { key: 'reader', 概念原型: 风格.听话人称呼 ?? '读者', 实体类别: '人称' }
      let 初始IR = new 形式化IR({
        语境: {
          语场话题: 内容.获得核心话题(),
          语式媒介: 输入.写作任务.includes('对话') ? '即时对话' : '正式长文',
          说话人,
          听话人,
          权力差: 风格.权力差,
          社交距离: 风格.社交距离,
        },
        内容,
        话语,
      })
      初始IR记录 = 初始IR.导出快照()
      let 方案 = await this.调用JSON(
        客户端,
        模型配置.模型,
        'Phase 2：按提及进行语用决策',
        模型调用列表,
        '你是语用学与风格决策器，只输出每次提及的表达参数。',
        构造语用规划提示(内容, 话语, 风格),
        批量语用决策Schema.transform((数据) => new 语用方案(初始IR, 数据, 风格)),
      )
      语用决策 = 方案.导出快照()
      let 已注解IR = await 初始IR.完成注解(方案.创建注解节点(), { 节点完成回调: (轨迹) => 节点轨迹列表.push(轨迹) })
      已注解IR.校验表达覆盖()
      最终注解快照 = 已注解IR.导出快照()
      渲染清单 = 编译IR渲染清单(已注解IR)

      // Phase 3 & 4：并发受限表层渲染 + 综合形式透镜与篇幅约束的 Best-of-N 挑选
      // 设计原则：渲染提示词只正面描述角色口吻、句法节奏与语义忠实度，不加入打地鼠式的“禁止 AI 腔/禁止升华”黑名单。
      // 事件身份与讲述顺序由内容和话语计划确定，渲染侧负责按提及组织表达。
      let 渲染温度 = 模型配置.支持温度 !== false
      let 听话人说明 =
        风格.听话人称呼 !== undefined
          ? `叙述时请自然使用“${风格.听话人称呼}”与读者对话或吐槽，体现社交距离（${String(风格.社交距离)}）与权力差（${String(风格.权力差)}）。`
          : `叙述视角需符合社交距离（${String(风格.社交距离)}）与权力差（${String(风格.权力差)}）。`
      let 渲染任务们 = Array.from({ length: 候选数量 }, async (_, 索引) => {
        let 渲染消息: Array<{ role: 'system' | 'user'; content: string }> = [
          {
            role: 'system',
            content: [
              '你是受限表层语言渲染器。严格按照目标人设、命题算子与修辞逻辑连接写出自然流畅的中文正文：',
              `1. 角色人设与口吻：你是「${风格.角色名称 ?? '叙述者'}」，${风格.心理与姿态描述}。${听话人说明}`,
              `2. 句法与节奏：遵守「${风格.句长倾向}」（典型句长 ${String(风格.典型句长区间[0])}~${String(风格.典型句长区间[1])} 字）与停顿节奏「${风格.停顿节奏倾向 ?? '短促句号利落'}」，并按清单中的言语行为（质问/反讽/感叹/断言）体现语气变化。`,
              '3. 忠实算子辖域与修辞连接：保留否定、可能、必然辖域及反事实条件关系；同一实体在相邻句子里自然使用代词或承前省略。',
              '4. 按话语片段与提及顺序展开，明确回忆和返回，回顾共享原事件身份。保持各片段时间参照，按段落预算完成篇幅，只输出最终正文。',
            ].join('\n'),
          },
          {
            role: 'user',
            content: [渲染清单, '', `原始任务要求（务必满足篇幅与格式约束）：${输入.写作任务}`].join('\n'),
          },
        ]
        let 请求参数: Record<string, unknown> = 渲染温度 ? { temperature: 0.65 } : {}
        let 调用开始 = Date.now()
        let 响应 = await 客户端.chat.completions.create({
          model: 模型配置.模型,
          ...(渲染温度 ? { temperature: 0.65 } : {}),
          messages: 渲染消息,
        })
        let 耗时毫秒 = Date.now() - 调用开始
        let 文本 = 响应.choices[0]?.message.content?.trim() ?? ''
        let 记录: 模型调用记录 = {
          阶段: `Phase 3：表层渲染 候选 ${索引 + 1}`,
          轮次: 1,
          模型: 模型配置.模型,
          请求参数,
          输入消息: 渲染消息,
          原始输出: 文本,
          耗时毫秒,
          结束原因: 响应.choices[0]?.finish_reason ?? null,
          用量: 响应.usage ?? null,
        }
        return { 文本, 记录 }
      })
      let 渲染结果们 = await Promise.all(渲染任务们)
      for (let [下标, 项] of 渲染结果们.entries()) {
        模型调用列表.push(项.记录)
        候选集.收录(项.文本, 下标 + 1)
      }
      let 最佳 = 候选集.获得最佳候选()
      最佳正文 = 最佳.正文
      最佳候选序号 = 最佳.序号
      return 最佳正文
    } catch (错误) {
      捕获错误 = 错误 instanceof Error ? 错误.message : String(错误)
      throw 错误
    } finally {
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
          候选数量,
          风格参数: 风格,
          形式生成目标: 语言形式目标.导出快照(),
        },
        内容记录,
        初始IR记录,
        话语计划: 话语计划记录,
        语用决策,
        节点轨迹列表,
        最终注解快照,
        渲染清单,
        候选评估列表: 候选集.导出评估(),
        最佳候选序号,
        最终正文: 最佳正文,
        模型调用列表,
        ...(捕获错误 !== undefined ? { 错误: 捕获错误 } : {}),
      }
      this.完整配置.调试回调?.(详情)
      if (输入.记录目录 !== undefined) {
        await 保存流水线中间记录(输入.记录目录, 详情)
      }
    }
  }
}

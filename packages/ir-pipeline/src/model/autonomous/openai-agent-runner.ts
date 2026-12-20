import { 智能体, 智能体工具, type 智能体事件 } from '@lsby/ai-agent'
import fs from 'node:fs'
import path from 'node:path'
import OpenAI from 'openai'
import { z } from 'zod'
import { z as z3 } from 'zod/v3'
import type { 题目类型 } from '../ir/ir-planner.js'
import type { 可渲染IR } from '../ir/ir.js'
import { 提取有效理论约束, type 人设参数配置, type 成文排版参数配置, type 理论参数集配置 } from '../runtime/config.js'
import { 写作IR工作台, type 工具定义 } from './ir-workbench.js'

export type 模型用量 = Awaited<ReturnType<智能体['对话']>>['用量'][number]

export type 模型连接参数 = Readonly<{ baseUrl: string; apiKey: string; model: string; 支持温度?: boolean | undefined }>

export type 模型主导写作输入 = Readonly<{
  写作任务: string
  题目类型: 题目类型
  人设: 人设参数配置
  理论: 理论参数集配置
  成文排版?: 成文排版参数配置 | undefined
  归档目录?: string | undefined
}>

export type 模型主导写作结果 = Readonly<{
  最终IR: 可渲染IR
  正文: string
  操作轨迹: readonly string[]
  事件日志: readonly 智能体事件[]
  用量列表: readonly 模型用量[]
  总耗时毫秒: number
  输出目录: string | null
}>

let 运行选项Schema = z
  .object({ 最大轮次: z.number().int().min(5).max(80).optional(), 温度: z.number().min(0).max(2).optional() })
  .strict()

let 工具通用返回值Schema = z3.object({ 结果: z3.enum(['成功', '失败']) }).passthrough()

let 最终交付Schema = z3
  .object({
    写作说明: z3.string().min(1).describe('简述本次自主选用的语域参数、话语组织与表达策略'),
    已完成提交: z3.boolean().describe('是否已调用 submit_article 完成最终正文提交'),
  })
  .strict()

function 构造系统提示(): string {
  return [
    '你是一名纯自然语言驱动的语言学架构师与写作者。',
    '这里没有任何固定工作流，每个语言学理论都是你手里的一件独立工具。',
    '',
    '工作规则：',
    '1. 构建最简中间表示：先依次调用 set_content（构建实体、时间范围、事件与命题，否定/可能/必然放入命题算子）与 plan_discourse（编排片段顺序与提及序列；可严格查表 set_content 返回的「话语预计算约束」）。这两步完成后，最简可渲染 IR 即已就绪。',
    '2. 自由选择理论优化：最简 IR 就绪后，你完全自由决定还要不要使用、以及使用哪些可选理论工具（apply_register、apply_politeness、apply_speech_act、apply_appraisal、apply_trimming、apply_expansion、apply_information_structure、apply_lexical_mapping、apply_prosody）来打磨中间表示；不需要的理论可以直接跳过，不满意的切片也可以随时重新调用对应工具覆盖（注意：重调 set_content 或 plan_discourse 会清空其下游切片）。对于用户明确指定的非 null 理论参数约束，请在对应理论与成文中严格贯彻；未指定的（为 null 的）由你自主决定。若有字数区间要求，请在规划「话语」各片段目标字数总和及撰写最终正文时严格满足。',
    '3. 严守契约：每次调用工具若触发 Schema 或领域不变量报错，请根据错误信息立即修正后重试。',
    '4. 渲染与交付：当你认为当前中间表示已经足够好时，调用 compile_render_manifest 获取渲染清单，严格依据清单中的命题、词汇映射与扩展卫星撰写结构化正文（不额外添加脱离命题依据的总结性自我评注或惯性垫话），并调用 submit_article 提交成功一次，随后立即调用 __submit_result__ 结束任务，切勿重复调用 submit_article。',
  ].join('\n')
}

function 包装为智能体工具(工具列表: readonly 工具定义[]): 智能体工具[] {
  return 工具列表.map((工具) =>
    智能体工具.创建({
      名称: 工具.名称,
      描述: 工具.描述,
      参数Schema: 工具.输入Schema,
      参数JSONSchema: 工具.输入JsonSchema,
      返回值Schema: 工具通用返回值Schema,
      实现: (参数: unknown): Promise<{ 结果: '成功' | '失败' } & Record<string, unknown>> => {
        try {
          let 原始结果 = 工具.执行(参数)
          if (typeof 原始结果 === 'object' && 原始结果 !== null && Array.isArray(原始结果) === false) {
            return Promise.resolve({ 结果: '成功', ...(原始结果 as Record<string, unknown>) })
          }
          return Promise.resolve({ 结果: '成功', 数据: 原始结果 })
        } catch (错误) {
          let 错误信息 = 错误 instanceof Error ? 错误.message : String(错误)
          return Promise.resolve({ 结果: '失败', 错误信息 })
        }
      },
    } as unknown as Parameters<typeof 智能体工具.创建>[0]),
  )
}

function 截断摘要(文本: string, 最大长度 = 120): string {
  return 文本.length <= 最大长度 ? 文本 : `${文本.slice(0, 最大长度)}...`
}

/**
 * 基于 @lsby/ai-agent 驱动「写作IR工作台」，
 * 作为模型主导自由演进模式在 API 侧的独立运行器。
 */
export class 模型主导写作运行器 {
  private readonly 模型连接: 模型连接参数
  private readonly 最大轮次: number
  private readonly 温度: number | undefined

  public constructor(模型连接: 模型连接参数, 选项?: { 最大轮次?: number; 温度?: number }) {
    this.模型连接 = 模型连接
    let 已校验 = 运行选项Schema.parse(选项 ?? {})
    this.最大轮次 = 已校验.最大轮次 ?? 40
    this.温度 = 已校验.温度
  }

  public async 运行(输入: 模型主导写作输入): Promise<模型主导写作结果> {
    let 开始时间 = Date.now()
    let 工作台 = new 写作IR工作台({
      写作任务: 输入.写作任务,
      题目类型: 输入.题目类型,
      人设: 输入.人设,
      理论: 输入.理论,
      成文排版: 输入.成文排版,
    })
    let 智能体实例 = new 智能体({
      工具列表: 包装为智能体工具(工作台.列出工具()),
      系统提示词: 构造系统提示(),
      最大循环轮次: this.最大轮次,
      最大校验重试次数: 3,
    })

    let 客户端 = new OpenAI({ baseURL: this.模型连接.baseUrl, apiKey: this.模型连接.apiKey })
    let 事件日志: 智能体事件[] = []
    let 有效约束 = 提取有效理论约束(输入.理论)
    let 约束提示块 =
      Object.keys(有效约束).length > 0
        ? ['', `用户显式指定的理论参数约束（未列出的理论与参数由你自主决定）：${JSON.stringify(有效约束)}`]
        : ['', '用户未固定任何理论参数，所有理论与表达参数均由你根据任务与人设自主决定。']

    let 回合 = await 智能体实例.对话({
      命令: [
        `请以「${输入.人设.名称}」（${输入.人设.描述}）的身份自主完成以下写作任务的 IR 构建与成文提交（任务类型：${输入.题目类型}）：`,
        '',
        输入.写作任务,
        ...约束提示块,
        '',
        '请直接从 set_content 开始构建最简中间表示。',
      ].join('\n'),
      预期结果Schema: 最终交付Schema,
      预期结果描述: '在调用 submit_article 成功提交正文后，汇报本次写作策略摘要。',
      openai客户端: 客户端,
      模型名称: this.模型连接.model,
      ...(this.模型连接.支持温度 === false ? {} : { 温度: this.温度 ?? 0.3 }),
      结果验证器: (): Promise<{ 通过: true } | { 通过: false; 错误信息: string }> => {
        if (工作台.是否已完成() === false) {
          return Promise.resolve({
            通过: false,
            错误信息:
              '尚未调用 submit_article 成功提交最终正文，请先完成最简 IR（set_content + plan_discourse）、按需优化后调用 compile_render_manifest 与 submit_article。',
          })
        }
        return Promise.resolve({ 通过: true })
      },
      回调: (事件: 智能体事件): Promise<void> => {
        事件日志.push(事件)
        if (事件.类型 === '工具调用结果') {
          console.log(
            `[ai-agent] ${事件.工具名称} -> ${事件.结果.结果} (${String(事件.耗时ms)}ms) ${截断摘要(JSON.stringify(事件.结果), 100)}`,
          )
        } else if (事件.类型 === '工具调用失败') {
          console.log(`[ai-agent] ${事件.工具名称} -> 失败: ${事件.错误信息}`)
        } else if (事件.类型 === '校验失败') {
          console.log(`[ai-agent] 校验失败(${String(事件.当前次数)}/${String(事件.最大次数)}): ${事件.错误信息}`)
        } else if (事件.类型 === '错误') {
          console.log(`[ai-agent] 错误: ${事件.错误信息}`)
        }
        return Promise.resolve()
      },
    } as unknown as Parameters<智能体['对话']>[0])

    let 最终正文 = 工作台.获得最终正文()
    let 最终IR = 工作台.获得可渲染IR快照()
    if (最终正文 === null || 最终IR === null) {
      throw new Error(`智能体未能完成写作交付，结束原因: ${回合.结束原因 ?? '未知'}`)
    }

    let 总耗时毫秒 = Date.now() - 开始时间
    let 实际输出目录: string | null = null
    if (输入.归档目录 !== undefined && 输入.归档目录.trim() !== '') {
      实际输出目录 = path.resolve(输入.归档目录)
      fs.mkdirSync(实际输出目录, { recursive: true })
      fs.writeFileSync(
        path.join(实际输出目录, 'content-model.json'),
        JSON.stringify(最终IR.内容.导出快照(), null, 2),
        'utf8',
      )
      fs.writeFileSync(
        path.join(实际输出目录, 'discourse-plan.json'),
        JSON.stringify(最终IR.话语.导出快照(), null, 2),
        'utf8',
      )
      fs.writeFileSync(path.join(实际输出目录, 'agent-events.json'), JSON.stringify(事件日志, null, 2), 'utf8')
      let 交付解析 = 最终交付Schema.safeParse(回合.结果)
      fs.writeFileSync(
        path.join(实际输出目录, 'execution-meta.json'),
        JSON.stringify(
          {
            模式: '模型主导自由演进(@lsby/ai-agent)',
            生成时间: new Date().toISOString(),
            模型: this.模型连接.model,
            写作任务: 输入.写作任务,
            题目类型: 输入.题目类型,
            写作说明: 交付解析.success ? 交付解析.data.写作说明 : '已完成自主规划与正文提交',
            有效理论约束: 有效约束,
            总耗时毫秒,
            操作轨迹: 工作台.获得操作轨迹(),
            用量列表: 回合.用量,
            审计汇总: 智能体实例.读取模型审计汇总(),
          },
          null,
          2,
        ),
        'utf8',
      )
      fs.writeFileSync(path.join(实际输出目录, 'result.txt'), 最终正文, 'utf8')
    }

    return {
      最终IR,
      正文: 最终正文,
      操作轨迹: 工作台.获得操作轨迹(),
      事件日志,
      用量列表: 回合.用量,
      总耗时毫秒,
      输出目录: 实际输出目录,
    }
  }
}

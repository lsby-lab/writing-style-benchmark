import { McpServer, type CallToolResult } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { 获得仓库根目录 } from './env.js'
import { 写作题目, type 检查结果, type 题目数据 } from './task.js'

export type 主动输入 = { 写作任务: string; 作者?: string | undefined; 记录目录?: string | undefined; 题目?: 题目数据 }

/** 主动实现不再依赖单轮注入，而是自主规划、调用工具或执行流水线后直接输出正文。 */
export abstract class 主动实现 {
  public abstract readonly 名称: string
  public abstract readonly 说明: string
  public readonly 配置?: unknown

  public abstract 生成正文(输入: 主动输入): string | Promise<string>
}

export type 主动引擎配置 = { 题目: 写作题目; 实现: 主动实现; 作者?: string; 仓库目录?: string; 基线目录?: string }

export type 主动运行结果 = { 题号: string; 目录: string }

type 运行记录 = {
  目录: string
  编号: string
  时间戳: number
  作者: string | null
  题目: 题目数据
  实现: string
  状态: 'running' | 'complete' | 'failed'
  正文?: string
  耗时秒?: number
  检查?: 检查结果
  错误?: string
}

async function 写入运行记录(记录: 运行记录): Promise<void> {
  let 写JSON = async (文件: string, 内容: unknown): Promise<void> => {
    await writeFile(path.join(记录.目录, 文件), JSON.stringify(内容, null, 2) + '\n', 'utf8')
  }
  await 写JSON('question.json', 记录.题目)
  await writeFile(path.join(记录.目录, 'output.txt'), 记录.正文 ?? '', 'utf8')
  await 写JSON('metadata.json', {
    id: 记录.编号,
    author: 记录.作者,
    implementation: 记录.实现,
    questionId: 记录.题目.id,
    unixTimestamp: 记录.时间戳,
    timestampUnit: 'milliseconds',
    startedAt: new Date(记录.时间戳).toISOString(),
    updatedAt: new Date().toISOString(),
    status: 记录.状态,
    elapsedSeconds: 记录.耗时秒 ?? null,
    checks:
      记录.检查 === undefined
        ? null
        : { passed: 记录.检查.通过, characterCount: 记录.检查.字数, issues: 记录.检查.问题 },
    error: 记录.错误 ?? null,
  })
}

/** 显式执行单题主动生成并检查字数/格式约束，将运行记录写入 baselines 目录。 */
export class 主动测试引擎 {
  public constructor(private readonly 配置: 主动引擎配置) {}

  public async 运行(): Promise<主动运行结果> {
    let 配置 = this.配置
    let 根目录 = 配置.仓库目录 ?? 获得仓库根目录()
    let 基线目录 = 配置.基线目录 ?? path.join(根目录, 'baselines')
    await mkdir(基线目录, { recursive: true })

    let 时间戳 = Date.now()
    let 编号 = String(时间戳)
    let 目录 = path.join(基线目录, 编号)
    await mkdir(目录)
    let 题目数据 = 配置.题目.导出()
    let 记录: 运行记录 = {
      目录,
      编号,
      时间戳,
      作者: 配置.作者 ?? null,
      题目: 题目数据,
      实现: 配置.实现.名称,
      状态: 'running',
    }
    await 写入运行记录(记录)
    try {
      let 开始时间 = Date.now()
      let 正文 = await 配置.实现.生成正文({ 写作任务: 题目数据.input, 作者: 配置.作者, 题目: 题目数据, 记录目录: 目录 })
      记录.正文 = 正文
      记录.耗时秒 = (Date.now() - 开始时间) / 1000
      记录.检查 = 配置.题目.检查(正文)
      记录.状态 = 'complete'
      await 写入运行记录(记录)
      return { 题号: 题目数据.id, 目录 }
    } catch (错误) {
      记录.状态 = 'failed'
      记录.错误 = 错误 instanceof Error ? 错误.message : String(错误)
      await 写入运行记录(记录)
      throw 错误
    }
  }
}

/** 主动运行入口代表一种主动实现方案的独立启动方式。 */
export abstract class 主动运行入口 {
  protected constructor(private readonly 配置: 主动引擎配置) {}

  public async 运行(): Promise<void> {
    let 引擎 = new 主动测试引擎(this.配置)
    console.log(await 引擎.运行())
  }
}

/** 创建主动基准 MCP 服务，暴露实现清单、文本生成与单题运行工具。 */
export async function 创建主动服务(
  实现们: readonly 主动实现[],
  仓库目录: string = 获得仓库根目录(),
): Promise<McpServer> {
  if (实现们.length === 0) throw new Error('至少需要一个主动实现')
  let 注册实现 = [...实现们]
  let 已见名称 = new Set<string>()
  for (let 实现 of 注册实现) {
    if (已见名称.has(实现.名称)) throw new Error(`重复主动实现：${实现.名称}`)
    已见名称.add(实现.名称)
  }
  // version 是 MCP 协议必填字段，不维护项目版本号。
  let 服务 = new McpServer({ name: 'benchmark-active', version: '' })
  服务.registerTool(
    'list_implementations',
    {
      description: '列出可用主动实现的名称和说明。',
      inputSchema: z.strictObject({}),
      annotations: { readOnlyHint: true },
    },
    (): CallToolResult => ({
      content: [
        { type: 'text', text: JSON.stringify(注册实现.map((实现) => ({ name: 实现.名称, description: 实现.说明 }))) },
      ],
    }),
  )
  服务.registerTool(
    'generate_text',
    {
      description: '按主动实现和当前写作任务直接生成正文。',
      inputSchema: z.strictObject({
        implementation: z.string().trim().min(1),
        task: z.string().trim().min(1),
        kind: z.enum(['article', 'rewrite', 'dialogue']),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ implementation, task, kind }): Promise<CallToolResult> => {
      let 实现 = 注册实现.find((候选) => 候选.名称 === implementation)
      if (实现 === undefined)
        return { isError: true, content: [{ type: 'text', text: `未知主动实现：${implementation}` }] }
      let 正文 = await 实现.生成正文({
        写作任务: task,
        题目: { id: 'MCP', title: 'MCP生成任务', kind, input: task, min: 1, max: 10000 },
      })
      return { content: [{ type: 'text', text: 正文 }] }
    },
  )
  服务.registerTool(
    'run_question',
    {
      description: '使用主动实现完成指定题目，自动检查并将正文保存到服务端 baselines 目录。',
      inputSchema: z.strictObject({
        implementation: z.string().trim().min(1),
        question: z.strictObject({
          id: z.string().min(1),
          title: z.string().min(1),
          kind: z.enum(['article', 'rewrite', 'dialogue']),
          input: z.string().min(1),
          min: z.number().int().positive(),
          max: z.number().int().positive(),
        }),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ implementation, question }): Promise<CallToolResult> => {
      let 实现 = 注册实现.find((候选) => 候选.名称 === implementation)
      if (实现 === undefined)
        return { isError: true, content: [{ type: 'text', text: `未知主动实现：${implementation}` }] }
      let 题目 = new 写作题目({
        编号: question.id,
        标题: question.title,
        类型: question.kind,
        要求: question.input,
        最少字数: question.min,
        最多字数: question.max,
      })
      let 引擎 = new 主动测试引擎({ 题目, 实现, 仓库目录 })
      let 结果 = await 引擎.运行()
      return { content: [{ type: 'text', text: JSON.stringify(结果) }] }
    },
  )
  return 服务
}

/** 主动MCP入口代表一种主动实现方案的 MCP 服务启动方式。 */
export abstract class 主动MCP入口 {
  protected constructor(private readonly 实现: 主动实现) {}

  public async 启动(): Promise<void> {
    let 服务 = await 创建主动服务([this.实现])
    serveStdio(() => 服务)
  }
}

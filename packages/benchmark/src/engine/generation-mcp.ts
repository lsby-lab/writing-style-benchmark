import { McpServer, type CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { 生成实现 } from '../base/generative.js'
import { 写作题目 } from '../questions/question.js'
import { 加载数据集 } from './data/dataset.js'
import { 获得包根目录 } from './env/repo-root.js'
import { 保存MCP基线结果 } from './evaluation/baseline.js'
import { 收集复现信息 } from './evaluation/provenance.js'

export async function 创建生成服务(实现们: readonly 生成实现[], 仓库目录: string = 获得包根目录()): Promise<McpServer> {
  if (实现们.length === 0) throw new Error('至少需要一个生成实现')
  let 注册实现 = [...实现们]
  let 已见名称 = new Set<string>()
  for (let 实现 of 注册实现) {
    if (已见名称.has(实现.名称)) throw new Error(`重复生成实现：${实现.名称}`)
    已见名称.add(实现.名称)
  }
  let 数据 = await 加载数据集(仓库目录)
  // version 是 MCP 协议必填字段，不维护项目版本号。
  let 服务 = new McpServer({ name: 'writing-style-benchmark-generative', version: '' })
  服务.registerTool(
    'list_implementations',
    {
      description: '列出可用生成实现的名称和说明。',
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
      description: '按生成实现和当前写作任务直接生成带风格的正文。',
      inputSchema: z.strictObject({
        implementation: z.string().trim().min(1),
        task: z.string().trim().min(1),
        kind: z.enum(['article', 'rewrite', 'dialogue']).optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ implementation, task, kind }): Promise<CallToolResult> => {
      let 实现 = 注册实现.find((候选) => 候选.名称 === implementation)
      if (实现 === undefined)
        return { isError: true, content: [{ type: 'text', text: `未知生成实现：${implementation}` }] }
      let 正文 = await 实现.生成正文({
        写作任务: task,
        ...(kind !== undefined
          ? { 题目: { id: 'MCP', title: 'MCP生成任务', kind, input: task, min: 1, max: 10000 } }
          : {}),
      })
      return { content: [{ type: 'text', text: 正文 }] }
    },
  )
  服务.registerTool(
    'run_question',
    {
      description: '使用生成实现完成指定题目，自动检查并将正文保存到服务端 baselines 目录，不评分。',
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
        return { isError: true, content: [{ type: 'text', text: `未知生成实现：${implementation}` }] }
      let 题目 = new 写作题目({
        编号: question.id,
        标题: question.title,
        类型: question.kind,
        要求: question.input,
        最少字数: question.min,
        最多字数: question.max,
      })
      let 复现 = await 收集复现信息(数据, 实现)
      let 正文 = await 实现.生成正文({ 写作任务: 题目.导出().input, 题目: 题目.导出() })
      let 已保存 = await 保存MCP基线结果({ 仓库目录, 题目, 作者: null, 实现名称: 实现.名称, 参考文本: '', 正文, 复现 })
      return { content: [{ type: 'text', text: JSON.stringify({ ...已保存, output: 正文 }) }] }
    },
  )
  return 服务
}

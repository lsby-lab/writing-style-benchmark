#!/usr/bin/env node
import { McpServer, type CallToolResult } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
import { IR写作会话, type 会话推进结果 } from './model/pipeline/writing-session.js'
import { 可选风格参数Schema } from './model/runtime/config.js'

let require = createRequire(import.meta.url)
let 包清单 = z.object({ version: z.string().min(1) }).parse(require('../package.json'))
let 会话空闲超时毫秒 = 60 * 60 * 1000

type 会话记录 = { 会话: IR写作会话; 最后活跃毫秒: number }

function 格式化工具结果(结果: 会话推进结果): CallToolResult {
  let 文本 =
    结果.状态 === '等待输入'
      ? JSON.stringify({
          status: 'awaiting_input',
          sessionId: 结果.会话id,
          step: 结果.说明书.步骤,
          instruction: '请严格按 systemPrompt、userPrompt 与 jsonSchema 推理生成结果对象，然后调用 ir_submit 提交。',
          systemPrompt: 结果.说明书.系统提示,
          userPrompt: 结果.说明书.用户提示,
          jsonSchema: 结果.说明书.jsonSchema,
        })
      : 结果.状态 === '校验失败'
        ? JSON.stringify({
            status: 'validation_error',
            sessionId: 结果.会话id,
            error: 结果.错误信息,
            instruction: '上一步提交未通过校验，请根据 error 中的具体原因修复 JSON 后重新调用 ir_submit 提交。',
            step: 结果.说明书.步骤,
            systemPrompt: 结果.说明书.系统提示,
            userPrompt: 结果.说明书.用户提示,
            jsonSchema: 结果.说明书.jsonSchema,
          })
        : JSON.stringify({ status: 'completed', sessionId: 结果.会话id, text: 结果.正文 })
  return { content: [{ type: 'text', text: 文本 }] }
}

/**
 * 反向委托IR写作MCP服务是一个无外部大模型依赖的纯状态机与领域校验服务。
 * 它将每一步需要推理的决策以说明书和 JSON Schema 形式反向交给宿主智能体，
 * 并在收到结果后执行全部算法与领域不变量校验，直至完成成文。
 */
export class 反向委托IR写作MCP服务 {
  private readonly 会话表 = new Map<string, 会话记录>()

  public 创建服务(): McpServer {
    let 服务 = new McpServer({ name: 'ir-pipeline-delegated', version: 包清单.version })

    服务.registerTool(
      'ir_start',
      {
        description:
          '启动受控写作会话（工作流：调用 ir_start -> 按返回的说明书与 jsonSchema 推理并反复调用 ir_submit 提交 -> 直到 status 为 completed 输出 text）。当用户提到人设、语气、句长、修饰克制度、叙事视角或用词风格要求时，请一并映射填入 style 参数（由各理论独立参数自动拼装）。',
        inputSchema: z.strictObject({
          task: z.string().trim().min(1).describe('用户的完整写作任务描述（含题材、要求与字数等）'),
          kind: z
            .enum(['article', 'rewrite', 'dialogue'])
            .optional()
            .describe(
              '可选的任务类型（article=写作，rewrite=改写/重写/去AI味，dialogue=对话回复）；省略时根据 task 自动推断',
            ),
          style: 可选风格参数Schema
            .optional()
            .describe('从用户自然语言中提取的风格参数，各理论字段均为可选，未提及字段可省略'),
        }),
      },
      async ({ task, kind, style }): Promise<CallToolResult> => {
        this.清理过期会话()
        let { 会话, 结果 } = await IR写作会话.启动({
          写作任务: task,
          风格: style,
          ...(kind !== undefined ? { 题目: { kind } } : {}),
        })
        this.会话表.set(会话.会话id, { 会话, 最后活跃毫秒: Date.now() })
        return 格式化工具结果(结果)
      },
    )

    服务.registerTool(
      'ir_submit',
      {
        description:
          '向当前挂起的写作步骤提交你推理生成的 JSON 结果。服务端会执行严格的领域不变量与 Schema 校验：校验失败时返回 error 请原地修复重交；通过后返回下一步说明书，直至 status 为 completed 并给出最终正文。',
        inputSchema: z.strictObject({
          sessionId: z.string().trim().min(1).describe('ir_start 返回的 sessionId'),
          payload: z.unknown().describe('按当前步骤 jsonSchema 构造的 JSON 对象'),
        }),
      },
      async ({ sessionId, payload }): Promise<CallToolResult> => {
        this.清理过期会话()
        let 记录 = this.会话表.get(sessionId)
        if (记录 === undefined) {
          return { isError: true, content: [{ type: 'text', text: `未知或已清理的会话：${sessionId}` }] }
        }
        记录.最后活跃毫秒 = Date.now()
        let 结果 = await 记录.会话.提交当前步骤(payload)
        if (结果.状态 === '已完成') this.会话表.delete(sessionId)
        return 格式化工具结果(结果)
      },
    )

    return 服务
  }

  public 启动(): void {
    serveStdio(() => this.创建服务())
  }

  private 清理过期会话(): void {
    let 截止 = Date.now() - 会话空闲超时毫秒
    for (let [会话id, 记录] of this.会话表) {
      if (记录.最后活跃毫秒 < 截止) {
        this.会话表.delete(会话id)
      }
    }
  }
}

let 入口路径 = process.argv[1]
if (入口路径 !== undefined && import.meta.url === pathToFileURL(入口路径).href) {
  new 反向委托IR写作MCP服务().启动()
}

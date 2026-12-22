#!/usr/bin/env node
import { McpServer, type CallToolResult } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
import { 写作运行器 } from '../pipeline/writing-runner.js'
import type { 模型连接参数 } from '../runtime/json-model-caller.js'

let require = createRequire(import.meta.url)
let 包清单 = z.object({ version: z.string().min(1) }).parse(require('../../../package.json'))

let 环境Schema = z.object({
  IR_PIPELINE_BASE_URL: z.string().trim().min(1),
  IR_PIPELINE_API_KEY: z.string(),
  IR_PIPELINE_MODEL: z.string().trim().min(1),
})

/** 从环境变量读取模型连接；缺项时启动即报错。 */
export function 读取环境模型连接(环境: NodeJS.ProcessEnv): 模型连接参数 {
  let 值 = 环境Schema.parse(环境)
  return { baseUrl: 值.IR_PIPELINE_BASE_URL, apiKey: 值.IR_PIPELINE_API_KEY, model: 值.IR_PIPELINE_MODEL }
}

/** 写作 MCP 服务：接收一段自然语言任务，规划并执行流水线，返回正文与规划结果。 */
export class 写作MCP服务 {
  private readonly 运行器: 写作运行器

  public constructor(模型连接: 模型连接参数) {
    this.运行器 = new 写作运行器(模型连接)
  }

  public 创建服务(): McpServer {
    let 服务 = new McpServer({ name: 'ir-pipeline', version: 包清单.version })
    服务.registerTool(
      'write',
      {
        description:
          '用一段自然语言布置写作任务：要写什么、什么场景、有哪些人物、什么口吻、参考例句等都可以写在里面。服务先规划写作流水线，再逐步执行并成文，耗时通常为数分钟。',
        inputSchema: z.object({ task: z.string().trim().min(1).describe('完整的写作任务描述') }).strict(),
      },
      async ({ task }): Promise<CallToolResult> => {
        try {
          let 结果 = await this.运行器.运行(task)
          return {
            content: [
              { type: 'text', text: 结果.正文 },
              {
                type: 'text',
                text: JSON.stringify({
                  任务摘要: 结果.任务摘要,
                  发声者列表: 结果.发声者列表,
                  思路列表: 结果.思路列表,
                  流水线: 结果.流水线,
                  总耗时毫秒: 结果.总耗时毫秒,
                }),
              },
            ],
          }
        } catch (错误) {
          return {
            isError: true,
            content: [{ type: 'text', text: 错误 instanceof Error ? 错误.message : String(错误) }],
          }
        }
      },
    )
    return 服务
  }

  public 启动(): void {
    serveStdio(() => this.创建服务())
  }
}

let 入口路径 = process.argv[1]
if (入口路径 !== undefined && import.meta.url === pathToFileURL(入口路径).href) {
  new 写作MCP服务(读取环境模型连接(process.env)).启动()
}

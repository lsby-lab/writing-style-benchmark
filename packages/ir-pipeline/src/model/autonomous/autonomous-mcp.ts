#!/usr/bin/env node
import { McpServer, type CallToolResult } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
import { 人设参数Schema, 成文排版参数Schema, 提取有效理论约束, 理论参数集Schema } from '../runtime/config.js'
import { 写作IR工作台 } from './ir-workbench.js'

let require = createRequire(import.meta.url)
let 包清单 = z.object({ version: z.string().min(1) }).parse(require('../../../package.json'))
let 会话空闲超时毫秒 = 60 * 60 * 1000

type 会话记录 = { 工作台: 写作IR工作台; 最后活跃毫秒: number }

let 默认人设 = { 名称: '冷静观察者', 描述: '冷静克制、像一个清醒的观察者在记笔记' }

/**
 * 自主写作 MCP 服务将「写作IR工作台」的工具集直接暴露为标准 MCP 工具。
 * 与 API 模式共享同一套工具契约与领域校验，支持会话内多轮局部修改与重新成文。
 */
export class 自主写作MCP服务 {
  private readonly 会话表 = new Map<string, 会话记录>()

  public 创建服务(): McpServer {
    let 服务 = new McpServer({ name: 'ir-pipeline-autonomous', version: 包清单.version })

    let 创建会话Schema = z
      .object({
        task: z.string().trim().min(1).describe('用户的完整写作任务描述（含题材、要求与字数等）'),
        kind: z
          .enum(['article', 'rewrite', 'dialogue'])
          .describe(
            '任务类型（article=写作，rewrite=改写/重写/转写，dialogue=对话/台词：任务描述说话情境，产出说出口的话）',
          ),
        persona: 人设参数Schema.describe('说话人角色名称与性格描述'),
        listener: z.string().trim().min(1).describe('这次的话是说给谁听或写给谁看的，根据任务判断'),
        theoryParams: 理论参数集Schema.describe('11项语言学理论参数；不控制的理论或字段必须显式传 null，不可省略'),
        layout: 成文排版参数Schema.optional().describe('可选的成文排版配置（是否输出标题、段落分隔符）'),
      })
      .strict()

    服务.registerTool(
      'create_writing_session',
      {
        description:
          '创建纯自然语言驱动的写作会话并返回 sessionId。先调用 set_content 与 plan_discourse 建立最简可渲染 IR，再自由选择任意可选理论工具（apply_register / apply_politeness / apply_speech_act / apply_appraisal / apply_trimming / apply_expansion / apply_information_structure / apply_lexical_mapping / apply_prosody）优化，最后调用 compile_render_manifest 与 submit_article 交付。',
        inputSchema: 创建会话Schema,
      },
      ({ task, kind, persona, listener, theoryParams, layout }): CallToolResult => {
        this.清理过期会话()
        let sessionId = globalThis.crypto.randomUUID()
        let 工作台 = new 写作IR工作台({
          写作任务: task,
          题目类型: kind,
          听话人: listener,
          人设: persona,
          理论: theoryParams,
          成文排版: layout,
        })
        this.会话表.set(sessionId, { 工作台, 最后活跃毫秒: Date.now() })
        let 有效约束 = 提取有效理论约束(theoryParams)
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                sessionId,
                当前IR状态: 工作台.获得IR就绪状态(),
                有效理论约束: 有效约束,
                instruction:
                  '会话已创建。请先调用 set_content 与 plan_discourse 构建最简可渲染 IR，随后自由选择需要的理论工具增量优化（严格遵守有效理论约束），满意后调用 compile_render_manifest 与 submit_article 交付。',
              }),
            },
          ],
        }
      },
    )

    let 工具模板列表 = new 写作IR工作台({
      写作任务: '模板',
      题目类型: 'article',
      听话人: '模板',
      人设: 默认人设,
      理论: {
        语域: null,
        内容: null,
        话语: null,
        礼貌: null,
        行为: null,
        评价: null,
        裁剪: null,
        扩展: null,
        结构: null,
        词汇: null,
        韵律: null,
      },
    }).列出工具()
    for (let 工具模板 of 工具模板列表) {
      let 带会话Schema = 工具模板.输入Schema
        .extend({ sessionId: z.string().trim().min(1).describe('create_writing_session 返回的 sessionId') })
        .strict()

      服务.registerTool(
        工具模板.名称,
        { description: 工具模板.描述, inputSchema: 带会话Schema },
        (原始参数: unknown): CallToolResult => {
          let 已解析 = 带会话Schema.parse(原始参数) as { sessionId: string } & Record<string, unknown>
          let { sessionId, ...工具参数 } = 已解析
          this.清理过期会话()
          let 记录 = this.会话表.get(sessionId)
          if (记录 === undefined) {
            return { isError: true, content: [{ type: 'text', text: `未知或已过期的会话：${sessionId}` }] }
          }
          记录.最后活跃毫秒 = Date.now()
          let 目标工作台 = 记录.工作台

          let 实际工具 = 目标工作台.列出工具().find((项) => 项.名称 === 工具模板.名称)
          if (实际工具 === undefined) {
            return { isError: true, content: [{ type: 'text', text: `未找到工具：${工具模板.名称}` }] }
          }
          try {
            let 输出 = 实际工具.执行(工具参数)
            return { content: [{ type: 'text', text: JSON.stringify(输出) }] }
          } catch (错误) {
            let 错误信息 = 错误 instanceof Error ? 错误.message : String(错误)
            return { isError: true, content: [{ type: 'text', text: 错误信息 }] }
          }
        },
      )
    }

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
  new 自主写作MCP服务().启动()
}

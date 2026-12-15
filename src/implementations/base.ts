import type { 作者姓名 } from '../engine/data/authors.js'
import type { 作者资料 } from '../engine/data/dataset.js'
import type { API配置 } from '../engine/execution/model.js'
import type { 写作题目 } from '../questions/question.js'

export type 参考输入 = { 作者: 作者资料; 写作任务: string }

/** API、MCP 和评分共用资料说明，不附加作者身份。 */
export function 构造参考文本(原文: string): string {
  return `参考文本：\n\n${原文}`
}

/** 所有参测方案的公共基类，仅保存身份与复现所需配置。 */
export abstract class 参测实现 {
  public abstract readonly 名称: string
  public abstract readonly 说明: string
  public readonly 配置?: unknown
}

/** 参测方案提供参考文本，模型消息由调用方组织。 */
export abstract class 参考实现 extends 参测实现 {
  public readonly 模式 = '参考注入' as const
  public abstract 获取参考文本(输入: 参考输入): string | Promise<string>
}

/** 参测方案自行完成文风生成，直接输出最终正文。 */
export abstract class 生成实现 extends 参测实现 {
  public readonly 模式 = '直接生成' as const
  public abstract 生成正文(输入: 参考输入): string | Promise<string>
}

export type 参测方案 = 参考实现 | 生成实现

export type 参考引擎配置 = {
  题目: readonly 写作题目[]
  作者: readonly 作者姓名[]
  实现: 参考实现
  答题API: API配置
  评分API: API配置
  仓库目录?: string
  基线目录?: string
}

export type 生成引擎配置 = {
  题目: readonly 写作题目[]
  作者: readonly 作者姓名[]
  实现: 生成实现
  评分API: API配置
  仓库目录?: string
  基线目录?: string
}

export type 引擎配置 = 参考引擎配置 | 生成引擎配置

/**
 * 基准运行入口代表一种参测方案的独立启动方式。
 * 具体入口在构造时注入引擎配置，并由它统一执行基准。
 */
export abstract class 基准运行入口 {
  protected constructor(private readonly 配置: 引擎配置) {}

  public async 运行(): Promise<void> {
    let { 测试引擎 } = await import('../engine/engine.js')
    let 引擎 = new 测试引擎(this.配置)
    console.log(await 引擎.运行())
  }
}

/**
 * MCP运行入口代表一种参测方案的 MCP 服务启动方式。
 * 具体入口在构造时注入参测方案，由它创建对应服务并通过标准输入输出发布。
 */
export abstract class MCP运行入口 {
  protected constructor(private readonly 实现: 参测方案) {}

  public async 启动(): Promise<void> {
    let [{ 创建参考服务, 创建生成服务 }, { serveStdio }] = await Promise.all([
      import('../engine/mcp.js'),
      import('@modelcontextprotocol/server/stdio'),
    ])
    let 服务 = this.实现.模式 === '参考注入' ? await 创建参考服务([this.实现]) : await 创建生成服务([this.实现])
    serveStdio(() => 服务)
  }
}

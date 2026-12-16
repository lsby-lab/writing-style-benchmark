import type { 生成引擎配置 } from '../engine/generation-engine.js'
import { 参测实现, type 生成输入 } from './implementation.js'

export type { 生成输入 }

/** 生成方案自行完成文风生成，直接输出最终正文，不依赖作家参考。 */
export abstract class 生成实现 extends 参测实现 {
  public abstract 生成正文(输入: 生成输入): string | Promise<string>
}

/**
 * 生成运行入口代表一种生成方案的独立启动方式。
 * 具体入口在构造时注入生成引擎配置，并由它统一执行。
 */
export abstract class 生成运行入口 {
  protected constructor(private readonly 配置: 生成引擎配置) {}

  public async 运行(): Promise<void> {
    let { 生成测试引擎 } = await import('../engine/generation-engine.js')
    let 引擎 = new 生成测试引擎(this.配置)
    console.log(await 引擎.运行())
  }
}

/**
 * 生成MCP入口代表一种生成方案的 MCP 服务启动方式。
 * 具体入口在构造时注入生成实现，由它创建生成服务并通过标准输入输出发布。
 */
export abstract class 生成MCP入口 {
  protected constructor(private readonly 实现: 生成实现) {}

  public async 启动(): Promise<void> {
    let [{ 创建生成服务 }, { serveStdio }] = await Promise.all([
      import('../engine/generation-mcp.js'),
      import('@modelcontextprotocol/server/stdio'),
    ])
    let 服务 = await 创建生成服务([this.实现])
    serveStdio(() => 服务)
  }
}

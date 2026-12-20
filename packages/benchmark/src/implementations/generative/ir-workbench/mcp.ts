import { 生成MCP入口 } from '../../../base/generative.js'
import { 获得环境配置 } from '../../../engine/env/env.js'
import { 基准自主写作实现 } from './index.js'

/** 自主写作工作台 MCP 入口。 */
export class 自主写作MCP入口 extends 生成MCP入口 {
  public constructor() {
    let 环境 = 获得环境配置()
    super(
      new 基准自主写作实现({
        模型: {
          地址: 环境.DEEPSEEK_BASE_URL,
          密钥: 环境.DEEPSEEK_API_KEY,
          模型: 环境.DEEPSEEK_MODEL,
          是否支持函数调用: true,
          支持温度: true,
          支持JSON模式: true,
          规划温度: 0.3,
          渲染温度: 0.65,
          规划最多轮次: 3,
          渲染最多轮次: 3,
        },
        人设: { 名称: '冷静观察者', 描述: '冷静克制、像一个清醒的观察者在记笔记' },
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
        成文排版: { 输出标题: true, 段落分隔符: '\n\n' },
      }),
    )
  }
}

await new 自主写作MCP入口().启动()

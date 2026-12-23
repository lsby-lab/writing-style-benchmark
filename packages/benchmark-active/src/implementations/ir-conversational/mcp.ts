import { 主动MCP入口 } from '../../engine.js'
import { 获得环境配置, 要求 } from '../../env.js'
import { 共享对话流水线实现 } from './index.js'

/** 共享对话流水线对照组的 MCP 入口。 */
export class 共享对话流水线MCP入口 extends 主动MCP入口 {
  public constructor() {
    let 环境 = 获得环境配置()
    super(
      new 共享对话流水线实现({
        模型: {
          baseUrl: 要求(环境.OPENKODO_BASE_URL, 'OPENKODO_BASE_URL'),
          apiKey: 要求(环境.OPENKODO_API_KEY, 'OPENKODO_API_KEY'),
          model: 要求(环境.OPENKODO_MODEL, 'OPENKODO_MODEL'),
          附加请求参数: { enable_thinking: false },
        },
      }),
    )
  }
}

await new 共享对话流水线MCP入口().启动()

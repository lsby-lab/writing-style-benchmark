import { 生成MCP入口 } from '../../../base/generative.js'
import { 获得环境配置, 要求 } from '../../../engine/env/env.js'
import { IR写作实现 } from './index.js'

/** IR 写作流水线的 MCP 入口。 */
export class IR写作MCP入口 extends 生成MCP入口 {
  public constructor() {
    let 环境 = 获得环境配置()
    super(
      new IR写作实现({
        模型: {
          baseUrl: 要求(环境.OPENKODO_BASE_URL, 'OPENKODO_BASE_URL'),
          apiKey: 要求(环境.OPENKODO_API_KEY, 'OPENKODO_API_KEY'),
          model: 要求(环境.OPENKODO_MODEL, 'OPENKODO_MODEL'),
          附加请求参数: { enable_thinking: false },
          最大并发: 4,
        },
      }),
    )
  }
}

await new IR写作MCP入口().启动()

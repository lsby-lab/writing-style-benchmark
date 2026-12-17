import { 生成MCP入口 } from '../../../base/generative.js'
import { 获得环境配置 } from '../../../engine/env/env.js'
import { IR流水线实现 } from './index.js'

/** IR流水线MCP入口包含该方案的服务与风格配置，并支持启动生成服务。 */
export class IR流水线MCP入口 extends 生成MCP入口 {
  public constructor() {
    let 环境 = 获得环境配置()
    super(
      new IR流水线实现({
        模型: {
          地址: 环境.DEEPSEEK_BASE_URL,
          密钥: 环境.DEEPSEEK_API_KEY,
          模型: 环境.DEEPSEEK_MODEL,
          是否支持函数调用: false,
        },
        风格参数: {
          人设: { 名称: '冷静观察者', 描述: '冷静克制、像一个清醒的观察者在记笔记' },
          理论: {
            语域: { 权力差: 0.2, 社交距离: 0.6, 语式媒介: '正式长文' },
            韵律: { 句长倾向: '短句为主', 典型句长区间: [8, 18], 偏好结尾标点: '。' },
          },
        },
      }),
    )
  }
}

await new IR流水线MCP入口().启动()

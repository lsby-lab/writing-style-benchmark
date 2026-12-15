import { 默认禁用AI腔模式 } from '@lsby/lens-box-language-form-lens'
import { MCP运行入口 } from '../base.js'
import { IR流水线实现 } from './index.js'

/** IR流水线MCP入口包含该方案的服务与风格配置，并支持启动生成服务。 */
export class IR流水线MCP入口 extends MCP运行入口 {
  public constructor() {
    super(
      new IR流水线实现({
        候选数量: 3,
        模型: {
          地址: process.env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com/v1',
          密钥: process.env.DEEPSEEK_API_KEY ?? '',
          模型: process.env.DEEPSEEK_MODEL ?? 'deepseek-chat',
          是否支持函数调用: false,
        },
        风格参数: {
          角色名称: '冷静观察者',
          句长倾向: '短句为主',
          典型句长区间: [8, 18],
          偏好结尾标点: '。',
          心理与姿态描述: '冷静克制、不绕弯子、不煽情、厌恶空洞排比和鸡汤总结，像一个清醒的观察者在记笔记',
          权力差: 0.2,
          社交距离: 0.6,
          句首挂件池: ['说到底', '其实'],
          句尾助词池: ['罢了', '而已'],
          禁用模式: [...默认禁用AI腔模式],
        },
      }),
    )
  }
}

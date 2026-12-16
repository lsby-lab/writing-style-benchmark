import { 生成运行入口 } from '../../../../base/generative.js'
import { 获得环境配置 } from '../../../../engine/env/env.js'
import { 生成评分器 } from '../../../../engine/evaluation/generation-scoring.js'
import 题目_等待 from '../../../../questions/article/W01.js'
import { IR流水线实现 } from '../index.js'

/** 实例 01：冷静观察者 + 短句为主（基准预设）。 */
export class 实例01_冷静短句 extends 生成运行入口 {
  public constructor() {
    let 环境 = 获得环境配置()
    super({
      题目: 题目_等待,
      实现: new IR流水线实现({
        模型: {
          地址: 环境.DEEPSEEK_BASE_URL,
          密钥: 环境.DEEPSEEK_API_KEY,
          模型: 环境.DEEPSEEK_MODEL,
          是否支持函数调用: false,
        },
        风格参数: {
          角色名称: '冷静观察者',
          句长倾向: '短句为主',
          典型句长区间: [8, 18],
          偏好结尾标点: '。',
          心理与姿态描述: '冷静克制、像一个清醒的观察者在记笔记',
          权力差: 0.2,
          社交距离: 0.6,
        },
      }),
      评分器: new 生成评分器({
        地址: 环境.DEEPSEEK_BASE_URL,
        密钥: 环境.DEEPSEEK_API_KEY,
        模型: 环境.DEEPSEEK_MODEL,
        参数: { temperature: 0, max_tokens: 4096 },
        超时毫秒: 1_800_000,
      }),
    })
  }
}

await new 实例01_冷静短句().运行()

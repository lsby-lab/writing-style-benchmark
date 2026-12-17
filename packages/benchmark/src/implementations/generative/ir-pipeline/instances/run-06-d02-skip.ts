import { 生成运行入口 } from '../../../../base/generative.js'
import { 获得环境配置 } from '../../../../engine/env/env.js'
import { 生成评分器 } from '../../../../engine/evaluation/generation-scoring.js'
import 题目_一次失败以后 from '../../../../questions/dialogue/D02.js'
import { IR流水线实现 } from '../index.js'

/** 实例 06：D02 一次失败以后（跳过 IR 流水线，同人设直调 DeepSeek 对照组）。 */
export class 实例06_D02_跳过流水线 extends 生成运行入口 {
  public constructor() {
    let 环境 = 获得环境配置()
    super({
      题目: 题目_一次失败以后,
      实现: new IR流水线实现(
        {
          模型: {
            地址: 环境.DEEPSEEK_BASE_URL,
            密钥: 环境.DEEPSEEK_API_KEY,
            模型: 环境.DEEPSEEK_MODEL,
            是否支持函数调用: false,
          },
          风格参数: {
            人设: { 名称: '冷静观察者', 描述: '冷静克制、像一个清醒的观察者在记笔记' },
            理论: {
              语域: { 权力差: 0.2, 社交距离: 0.6, 语式媒介: '即时对话' },
              内容: { 事件颗粒度: '均衡叙事', 允许现场闲笔: true },
              话语: { 叙事推进偏好: '允许插叙回望', 段落合并倾向: '自然均衡' },
              礼貌: { 缓冲倾向: '适度顾全' },
              行为: { 语力偏好: '陈述为主', 情绪波动幅度: '克制平稳' },
              评价: { 默认介入倾向: '独白断言', 修饰克制度: '动词内化为主', 评价密度: '低' },
              裁剪: { 省略倾向: '适度承前省略', 句法合并倾向: '适度合并' },
              词汇: { 语域倾向: '平实白话', 虚词密度倾向: '偏低' },
              韵律: { 句长倾向: '短句为主', 典型句长区间: [8, 18], 偏好结尾标点: '。' },
            },
          },
        },
        '跳过流水线',
      ),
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

await new 实例06_D02_跳过流水线().运行()

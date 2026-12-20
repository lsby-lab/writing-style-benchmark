import { 生成运行入口 } from '../../../../base/generative.js'
import { 获得环境配置 } from '../../../../engine/env/env.js'
import { 生成评分器 } from '../../../../engine/evaluation/generation-scoring.js'
import 题目_等待 from '../../../../questions/article/W01.js'
import { 基准自主写作实现 } from '../index.js'

/** 实例 01：冷静观察者（部分约束韵律与评价，其余显式传 null 交由模型自主决定）。 */
export class 实例01_冷静观察者 extends 生成运行入口 {
  public constructor() {
    let 环境 = 获得环境配置()
    super({
      题目: 题目_等待,
      实现: new 基准自主写作实现({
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
          评价: { 默认介入倾向: null, 修饰克制度: '动词内化为主', 评价密度: '低' },
          裁剪: null,
          扩展: null,
          结构: null,
          词汇: null,
          韵律: {
            句长倾向: '短句为主',
            停顿节奏倾向: '短促句号利落',
            音步偏好: null,
            典型句长区间: null,
            语气助词补偿: '禁用',
          },
        },
        成文排版: { 输出标题: true, 段落分隔符: '\n\n' },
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

await new 实例01_冷静观察者().运行()

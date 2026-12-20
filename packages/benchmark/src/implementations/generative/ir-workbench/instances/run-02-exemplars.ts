import { 生成运行入口 } from '../../../../base/generative.js'
import { 获得环境配置 } from '../../../../engine/env/env.js'
import { 生成评分器 } from '../../../../engine/evaluation/generation-scoring.js'
import 题目_等待 from '../../../../questions/article/W01.js'
import { 基准自主写作实现 } from '../index.js'

/** 实例 02：全 null 自由模式（所有理论参数均显式传 null，完全由自然语言与人设驱动）。 */
export class 实例02_全空自由模式 extends 生成运行入口 {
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
          规划温度: 0.5,
          渲染温度: 0.7,
          规划最多轮次: 3,
          渲染最多轮次: 3,
        },
        人设: {
          名称: '毒舌观察者',
          描述: '聪明早熟、傲慢调皮又嘴硬心软，喜欢用居高临下的反问与嘲笑逗弄笨蛋大哥哥，但其实很认真在意',
        },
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

await new 实例02_全空自由模式().运行()

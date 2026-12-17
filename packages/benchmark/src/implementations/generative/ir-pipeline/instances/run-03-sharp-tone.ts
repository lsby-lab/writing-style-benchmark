import { 生成运行入口 } from '../../../../base/generative.js'
import { 获得环境配置 } from '../../../../engine/env/env.js'
import { 生成评分器 } from '../../../../engine/evaluation/generation-scoring.js'
import 题目_等待 from '../../../../questions/article/W01.js'
import { IR流水线实现 } from '../index.js'

/** 实例 03：强人格自嘲吐槽 + 反问感叹多（测试高语用波动下的句式丰富度）。 */
export class 实例03_锐评反问 extends 生成运行入口 {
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
          人设: {
            名称: '敏锐吐槽者',
            描述: '嘴硬心细、带点轻微自嘲与冷幽默，以“你”称呼对方，善用反问与口语转折，讨厌空洞抒情',
          },
          理论: {
            语域: { 权力差: -0.1, 社交距离: 0.3, 语式媒介: '短评吐槽' },
            礼貌: { 缓冲倾向: '直白率真' },
            行为: { 语力偏好: '夹叙夹议反问', 情绪波动幅度: '适中起伏' },
            评价: { 默认介入倾向: '自我改口', 修饰克制度: '动词内化为主', 评价密度: '高' },
            词汇: { 语域倾向: '口语日常', 虚词密度倾向: '适中' },
            韵律: { 句长倾向: '长短交错', 停顿节奏倾向: '反问感叹多', 典型句长区间: [8, 26], 偏好结尾标点: '。' },
          },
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

await new 实例03_锐评反问().运行()

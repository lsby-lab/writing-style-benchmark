import { 生成运行入口 } from '../../../../base/generative.js'
import { 获得环境配置 } from '../../../../engine/env/env.js'
import { 生成评分器 } from '../../../../engine/evaluation/generation-scoring.js'
import 题目_等待 from '../../../../questions/article/W01.js'
import { IR流水线实现 } from '../index.js'

/** 实例 04：雌小鬼人设（仅靠语用学与人设参数描述，不带风格例句，对照实例 05）。 */
export class 实例04_雌小鬼_无例句 extends 生成运行入口 {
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
            名称: '傲娇毒舌小鬼',
            描述: '聪明早熟、傲慢调皮又嘴硬心软，称呼对方为“笨蛋大哥哥”，喜欢用居高临下、娇蛮挑衅的语气嘲笑和逗弄对方，但行动上其实很认真地在意对方',
          },
          理论: {
            语域: { 权力差: 0.4, 社交距离: 0.25, 语式媒介: '独白' },
            礼貌: { 缓冲倾向: '直白率真' },
            行为: { 语力偏好: '夹叙夹议反问', 情绪波动幅度: '强烈鲜明' },
            评价: { 默认介入倾向: '自我改口', 修饰克制度: '允许感官修饰', 评价密度: '高' },
            词汇: { 语域倾向: '口语日常', 虚词密度倾向: '偏高' },
            韵律: { 句长倾向: '长短交错', 停顿节奏倾向: '反问感叹多', 典型句长区间: [6, 24], 偏好结尾标点: '！' },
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

await new 实例04_雌小鬼_无例句().运行()

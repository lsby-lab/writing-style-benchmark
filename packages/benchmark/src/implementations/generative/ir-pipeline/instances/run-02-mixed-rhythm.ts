import { 生成运行入口 } from '../../../../base/generative.js'
import { 获得环境配置 } from '../../../../engine/env/env.js'
import { 生成评分器 } from '../../../../engine/evaluation/generation-scoring.js'
import 题目_等待 from '../../../../questions/article/W01.js'
import { IR流水线实现 } from '../index.js'

/** 实例 02：长短交错 + 波澜不惊（测试放开句长与虚词密度后对电报排比腔的抑制效果）。 */
export class 实例02_长短交错 extends 生成运行入口 {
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
          人设: { 名称: '散文记录者', 描述: '从容耐心地观察日常细节，允许长句铺陈与短句收束自然交替，不刻意制造排比' },
          理论: {
            语域: { 权力差: 0.1, 社交距离: 0.5, 语式媒介: '正式长文' },
            内容: { 事件颗粒度: '微观细致', 允许现场闲笔: true },
            话语: { 叙事推进偏好: '允许插叙回望', 段落合并倾向: '紧凑大段' },
            评价: { 默认介入倾向: '留白试探', 修饰克制度: '允许感官修饰', 评价密度: '中' },
            裁剪: { 省略倾向: '适度承前省略', 句法合并倾向: '适度合并' },
            词汇: { 语域倾向: '书面雅致', 虚词密度倾向: '适中' },
            韵律: { 句长倾向: '长短交错', 停顿节奏倾向: '波澜不惊', 典型句长区间: [10, 32], 偏好结尾标点: '。' },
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

await new 实例02_长短交错().运行()

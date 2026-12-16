import { 基准运行入口 } from '../../../base/prompt-based.js'
import { 作者 } from '../../../engine/data/authors.js'
import { 获得环境配置 } from '../../../engine/env/env.js'
import { 仿写评分器 } from '../../../engine/evaluation/reference-scoring.js'
import 题目_等待 from '../../../questions/article/W01.js'
import { 向量检索实现, 默认向量缓存目录 } from './index.js'

/** 向量运行入口包含该方案的基准配置，并支持执行完整基准。 */
export class 向量运行入口 extends 基准运行入口 {
  public constructor() {
    let 环境 = 获得环境配置()
    let 实现 = new 向量检索实现({
      类型: '本地',
      模型: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
      精度: 'fp32',
      缓存目录: 默认向量缓存目录,
      检索数量: 30, // 返回最相似的 N 句原文。
      批量大小: 32, // 每次编码的原句数量。
    })

    super({
      作者: 作者.朱光潜,
      题目: 题目_等待,
      实现,
      答题API: {
        地址: 环境.LOCAL_GPT_OSS_20B_BASE_URL,
        密钥: 环境.LOCAL_GPT_OSS_20B_API_KEY,
        模型: 环境.LOCAL_GPT_OSS_20B_MODEL,
        参数: { temperature: 0.7, max_tokens: 8192, seed: 42, reasoning_effort: 'low' },
        超时毫秒: 1_800_000,
      },
      评分器: new 仿写评分器({
        作者: 作者.朱光潜,
        api配置: {
          地址: 环境.LOCAL_GPT_OSS_20B_BASE_URL,
          密钥: 环境.LOCAL_GPT_OSS_20B_API_KEY,
          模型: 环境.LOCAL_GPT_OSS_20B_MODEL,
          参数: { temperature: 0, max_tokens: 4096, seed: 42, reasoning_effort: 'low' },
          超时毫秒: 1_800_000,
        },
      }),
    })
  }
}

await new 向量运行入口().运行()

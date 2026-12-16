import { 生成运行入口 } from '../../../../base/generative.js'
import { 获得环境配置 } from '../../../../engine/env/env.js'
import { 生成评分器 } from '../../../../engine/evaluation/generation-scoring.js'
import 题目_等待 from '../../../../questions/article/W01.js'
import type { 写作题目 } from '../../../../questions/question.js'
import { IR流水线实现, type 风格参数配置 } from '../index.js'

export type IR实例选项 = { 题目?: 写作题目 | undefined; 候选数量?: number | undefined; 风格参数: 风格参数配置 }

/** 构造复用的 IR 流水线运行入口类，统一注入环境配置与生成评分器，普通导入不触发任何网络请求。 */
export function 创建IR运行入口类(选项: IR实例选项): new () => 生成运行入口 {
  return class extends 生成运行入口 {
    public constructor() {
      let 环境 = 获得环境配置()
      super({
        题目: 选项.题目 ?? 题目_等待,
        实现: new IR流水线实现({
          候选数量: 选项.候选数量 ?? 3,
          模型: {
            地址: 环境.DEEPSEEK_BASE_URL,
            密钥: 环境.DEEPSEEK_API_KEY,
            模型: 环境.DEEPSEEK_MODEL,
            是否支持函数调用: false,
          },
          风格参数: 选项.风格参数,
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
}

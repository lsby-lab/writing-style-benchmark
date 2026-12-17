import type { 基础IR } from '../ir/ir.js'
import type { 风格参数配置 } from '../runtime/config.js'

export type 题目类型 = 'article' | 'rewrite' | 'dialogue'

/** 构造流水线起点的基础 IR（仅包含全局通用假设）。 */
export function 构造基础IR(输入: {
  原始任务: string
  提示任务: string
  题目类型: 题目类型
  风格: 风格参数配置
}): 基础IR {
  return {
    原始任务: 输入.原始任务,
    提示任务: 输入.提示任务,
    题目类型: 输入.题目类型,
    人设: {
      说话人: { key: 'speaker', 概念原型: 输入.风格.人设.名称, 实体类别: '人称' },
      听话人: { key: 'reader', 概念原型: 输入.风格.人设.听话人, 实体类别: '人称' },
    },
  }
}

import { z } from 'zod'
import { 评价与级差理论 } from '../theories/appraisal-theory.js'
import { 内容构建理论 } from '../theories/content-theory.js'
import { 话语组织理论 } from '../theories/discourse-theory.js'
import { 信息结构理论 } from '../theories/information-structure-theory.js'
import { 信息裁剪理论 } from '../theories/information-trimming-theory.js'
import { 词汇映射理论 } from '../theories/lexical-mapping-theory.js'
import { 礼貌策略理论 } from '../theories/politeness-theory.js'
import { 韵律封装理论 } from '../theories/prosody-theory.js'
import { 语域理论 } from '../theories/register-theory.js'
import { 修辞扩展理论 } from '../theories/rhetorical-expansion-theory.js'
import { 言语行为理论 } from '../theories/speech-act-theory.js'
import type { 流水线调试详情 } from './debug-types.js'

export type IR流水线模型配置 = {
  地址: string
  密钥: string
  模型: string
  是否支持函数调用: boolean
  支持温度: boolean
  支持JSON模式: boolean
  规划温度: number
  渲染温度: number
  规划最多轮次: number
  渲染最多轮次: number
}

export let 人设参数Schema = z
  .object({
    名称: z.string().trim().min(1).describe('说话人角色名称'),
    描述: z.string().trim().min(1).describe('说话人的性格、姿态与称呼等整体描述'),
    听话人: z.string().trim().min(1).describe('听话人或目标受众名称'),
    听话人描述: z.string().trim().min(1).describe('听话人的身份、关系或交互姿态描述'),
  })
  .strict()

export type 人设参数配置 = z.infer<typeof 人设参数Schema>

export let 排版与修辞参数Schema = z
  .object({
    输出标题: z.boolean().describe('是否在最终成文中输出标题'),
    段落分隔符: z.string().describe('片段之间的拼接分隔符'),
  })
  .strict()

export type 排版与修辞参数配置 = z.infer<typeof 排版与修辞参数Schema>

export let 理论参数集Schema = z
  .object({
    语域: 语域理论.参数Schema,
    内容: 内容构建理论.参数Schema,
    话语: 话语组织理论.参数Schema,
    礼貌: 礼貌策略理论.参数Schema,
    行为: 言语行为理论.参数Schema,
    评价: 评价与级差理论.参数Schema,
    裁剪: 信息裁剪理论.参数Schema,
    扩展: 修辞扩展理论.参数Schema,
    结构: 信息结构理论.参数Schema,
    词汇: 词汇映射理论.参数Schema,
    韵律: 韵律封装理论.参数Schema,
  })
  .strict()

export type 理论参数集配置 = z.infer<typeof 理论参数集Schema>

/** 由全局通用人设底座与各理论独立参数块拼装而成的完整风格参数协议。 */
export let 风格参数Schema = z
  .object({
    人设: 人设参数Schema,
    理论: 理论参数集Schema,
    风格例句: z.array(z.string().trim().min(1)).describe('表层渲染例句列表；为空数组时不注入'),
    排版与修辞: 排版与修辞参数Schema.describe('成文排版格式与表层修辞约束配置'),
  })
  .strict()

export type 风格参数配置 = z.infer<typeof 风格参数Schema>

export type IR流水线配置 = {
  模型?: IR流水线模型配置 | undefined
  风格参数: 风格参数配置
  调试回调?: ((详情: 流水线调试详情) => void) | undefined
}

export type 可序列化IR流水线配置 = {
  模型?: (Omit<IR流水线模型配置, '密钥'> & { 密钥: string }) | undefined
  风格参数: 风格参数配置
}

/** 生成可安全克隆且不含明文密钥和函数引用的配置快照，供复现信息与基线记录使用。 */
export function 脱敏流水线配置(配置: IR流水线配置): 可序列化IR流水线配置 {
  let 结果: 可序列化IR流水线配置 = { 风格参数: structuredClone(配置.风格参数) }
  if (配置.模型 !== undefined) {
    结果.模型 = {
      地址: 配置.模型.地址,
      密钥: 配置.模型.密钥 === '' ? '' : '***',
      模型: 配置.模型.模型,
      是否支持函数调用: 配置.模型.是否支持函数调用,
      支持温度: 配置.模型.支持温度,
      支持JSON模式: 配置.模型.支持JSON模式,
      规划温度: 配置.模型.规划温度,
      渲染温度: 配置.模型.渲染温度,
      规划最多轮次: 配置.模型.规划最多轮次,
      渲染最多轮次: 配置.模型.渲染最多轮次,
    }
  }
  return 结果
}

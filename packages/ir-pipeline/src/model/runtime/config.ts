import { z } from 'zod'
import { 评价与级差理论 } from '../theories/appraisal-theory.js'
import { 内容构建理论 } from '../theories/content-theory.js'
import { 话语组织理论 } from '../theories/discourse-theory.js'
import { 信息结构理论 } from '../theories/information-structure-theory.js'
import { 信息裁剪理论 } from '../theories/information-trimming-theory.js'
import { 词汇映射理论 } from '../theories/lexical-mapping-theory.js'
import { 礼貌策略理论 } from '../theories/politeness-theory.js'
import { 韵律封装理论 } from '../theories/prosody-theory.js'
import { 修辞扩展理论 } from '../theories/rhetorical-expansion-theory.js'
import { 言语行为理论 } from '../theories/speech-act-theory.js'
import type { 流水线调试详情 } from './debug-types.js'

export type IR流水线模型配置 = {
  地址: string
  密钥: string
  模型: string
  是否支持函数调用?: boolean | undefined
  支持温度?: boolean | undefined
  支持JSON模式?: boolean | undefined
}

export let 人设参数Schema = z
  .object({
    角色名称: z.string().trim().min(1).optional().describe('说话人角色称谓'),
    听话人称呼: z.string().trim().min(1).optional().describe('听话人称呼'),
    心理与姿态描述: z.string().trim().min(1).describe('说话人的整体心理姿态与叙事视角描述'),
    权力差: z.number().describe('说话人相对听话人的权力差（正值表示说话人地位更高）'),
    社交距离: z.number().describe('说话人与听话人之间的社交疏离程度（0～1）'),
  })
  .strict()

export type 人设参数配置 = z.infer<typeof 人设参数Schema>

/** 由共享人设底座与各理论独立导出的参数 Schema 自动拼装而成的完整风格参数协议。 */
export let 风格参数Schema = z
  .object({
    ...人设参数Schema.shape,
    内容: 内容构建理论.参数Schema.optional(),
    话语: 话语组织理论.参数Schema.optional(),
    礼貌: 礼貌策略理论.参数Schema.optional(),
    言语行为: 言语行为理论.参数Schema.optional(),
    评价: 评价与级差理论.参数Schema.optional(),
    裁剪: 信息裁剪理论.参数Schema.optional(),
    扩展: 修辞扩展理论.参数Schema.optional(),
    信息结构: 信息结构理论.参数Schema.optional(),
    词汇: 词汇映射理论.参数Schema.optional(),
    韵律: 韵律封装理论.参数Schema,
    风格例句: z
      .array(z.string().trim().min(1))
      .optional()
      .describe('可选的表层渲染例句列表；传入时在最终渲染阶段作为语感示范，不传则不注入'),
  })
  .strict()

export type 风格参数配置 = z.infer<typeof 风格参数Schema>

export let 可选风格参数Schema = z
  .object({
    角色名称: 人设参数Schema.shape.角色名称,
    听话人称呼: 人设参数Schema.shape.听话人称呼,
    心理与姿态描述: 人设参数Schema.shape.心理与姿态描述.optional(),
    权力差: 人设参数Schema.shape.权力差.optional(),
    社交距离: 人设参数Schema.shape.社交距离.optional(),
    内容: 内容构建理论.参数Schema.optional(),
    话语: 话语组织理论.参数Schema.optional(),
    礼貌: 礼貌策略理论.参数Schema.optional(),
    言语行为: 言语行为理论.参数Schema.optional(),
    评价: 评价与级差理论.参数Schema.optional(),
    裁剪: 信息裁剪理论.参数Schema.optional(),
    扩展: 修辞扩展理论.参数Schema.optional(),
    信息结构: 信息结构理论.参数Schema.optional(),
    词汇: 词汇映射理论.参数Schema.optional(),
    韵律: 韵律封装理论.参数Schema.partial().optional(),
    风格例句: z
      .array(z.string().trim().min(1))
      .optional()
      .describe('可选的表层渲染例句列表；传入时在最终渲染阶段作为语感示范，不传则不注入'),
  })
  .strict()

export type 可选风格参数配置 = z.infer<typeof 可选风格参数Schema>

export type IR流水线配置 = {
  模型?: IR流水线模型配置 | undefined
  风格参数?: 风格参数配置 | undefined
  调试回调?: ((详情: 流水线调试详情) => void) | undefined
}

export type 可序列化IR流水线配置 = {
  模型?: (Omit<IR流水线模型配置, '密钥'> & { 密钥: string }) | undefined
  风格参数?: 风格参数配置 | undefined
}

export let 默认模型配置: IR流水线模型配置 = {
  地址: 'http://127.0.0.1:11434/v1',
  密钥: 'ollama',
  模型: 'gpt-oss-20b',
  是否支持函数调用: true,
}

export let 默认风格参数: 风格参数配置 = {
  角色名称: '冷静观察者',
  心理与姿态描述: '冷静克制、像一个清醒的观察者在记笔记',
  权力差: 0.2,
  社交距离: 0.6,
  内容: { 事件颗粒度: '均衡叙事', 允许现场闲笔: true },
  话语: { 叙事推进偏好: '允许插叙回望', 段落合并倾向: '自然均衡' },
  礼貌: { 缓冲倾向: '适度顾全' },
  言语行为: { 语力偏好: '陈述为主', 情绪波动幅度: '克制平稳' },
  评价: { 默认介入倾向: '独白断言', 修饰克制度: '动词内化为主', 评价密度: '低' },
  裁剪: { 省略倾向: '适度承前省略', 句法合并倾向: '适度合并' },
  词汇: { 语域倾向: '平实白话', 虚词密度倾向: '偏低' },
  韵律: { 句长倾向: '短句为主', 典型句长区间: [8, 18], 偏好结尾标点: '。' },
}

export function 提取人设参数(风格: 风格参数配置): 人设参数配置 {
  return {
    ...(风格.角色名称 !== undefined ? { 角色名称: 风格.角色名称 } : {}),
    ...(风格.听话人称呼 !== undefined ? { 听话人称呼: 风格.听话人称呼 } : {}),
    心理与姿态描述: 风格.心理与姿态描述,
    权力差: 风格.权力差,
    社交距离: 风格.社交距离,
  }
}

export function 合并风格参数(覆盖?: 可选风格参数配置): 风格参数配置 {
  if (覆盖 === undefined) return structuredClone(默认风格参数)
  return 风格参数Schema.parse({
    ...默认风格参数,
    ...覆盖,
    内容: { ...默认风格参数.内容, ...覆盖.内容 },
    话语: { ...默认风格参数.话语, ...覆盖.话语 },
    礼貌: { ...默认风格参数.礼貌, ...覆盖.礼貌 },
    言语行为: { ...默认风格参数.言语行为, ...覆盖.言语行为 },
    评价: { ...默认风格参数.评价, ...覆盖.评价 },
    裁剪: { ...默认风格参数.裁剪, ...覆盖.裁剪 },
    词汇: { ...默认风格参数.词汇, ...覆盖.词汇 },
    韵律: {
      ...默认风格参数.韵律,
      ...覆盖.韵律,
      ...(覆盖.韵律?.典型句长区间 !== undefined ? { 典型句长区间: [...覆盖.韵律.典型句长区间] } : {}),
    },
    ...(覆盖.风格例句 !== undefined ? { 风格例句: [...覆盖.风格例句] } : {}),
  })
}

/** 生成可安全克隆且不含明文密钥和函数引用的配置快照，供复现信息与基线记录使用。 */
export function 脱敏流水线配置(配置: IR流水线配置): 可序列化IR流水线配置 {
  let 结果: 可序列化IR流水线配置 = {}
  if (配置.模型 !== undefined) {
    结果.模型 = {
      地址: 配置.模型.地址,
      密钥: 配置.模型.密钥 === '' ? '' : '***',
      模型: 配置.模型.模型,
      ...(配置.模型.是否支持函数调用 !== undefined ? { 是否支持函数调用: 配置.模型.是否支持函数调用 } : {}),
      ...(配置.模型.支持温度 !== undefined ? { 支持温度: 配置.模型.支持温度 } : {}),
      ...(配置.模型.支持JSON模式 !== undefined ? { 支持JSON模式: 配置.模型.支持JSON模式 } : {}),
    }
  }
  if (配置.风格参数 !== undefined) {
    结果.风格参数 = structuredClone(配置.风格参数)
  }
  return 结果
}

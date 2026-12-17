import { 叠加IR, type 交际语境, type 基础IR, type 完整IR } from '../ir/ir.js'
import { 提取人设参数, type 风格参数配置 } from '../runtime/config.js'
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
import type { 模型调用器, 语言学理论 } from '../theories/theory-types.js'

export type 题目类型 = 'article' | 'rewrite' | 'dialogue'

export type 理论执行器 = <
  前置需求 extends Record<string, unknown>,
  新增产出 extends Record<string, unknown>,
  当前IR extends 前置需求,
>(
  ir: 当前IR,
  理论: 语言学理论<前置需求, 新增产出>,
) => Promise<Omit<当前IR, keyof 新增产出> & 新增产出>

/** 根据显式题目类型或任务文本推断作品类型。 */
export function 推断题目类型(写作任务: string, 题目?: { kind: 题目类型 }): 题目类型 {
  if (题目 !== undefined) return 题目.kind
  if (写作任务.includes('对话')) return 'dialogue'
  if (/重写|改写|转写|去\s*AI\s*味/i.test(写作任务)) return 'rewrite'
  return 'article'
}

function 推断语式媒介(题目类型: 题目类型, 写作任务: string): 交际语境['语式媒介'] {
  if (题目类型 === 'dialogue' || 写作任务.includes('对话')) return '即时对话'
  if (写作任务.includes('吐槽') || 写作任务.includes('短评')) return '短评吐槽'
  if (写作任务.includes('独白')) return '独白'
  return '正式长文'
}

/** 构造流水线与会话共用的起点基础 IR。 */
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
    语境: {
      语场话题: '未定',
      语式媒介: 推断语式媒介(输入.题目类型, 输入.原始任务),
      说话人: { key: 'speaker', 概念原型: 输入.风格.角色名称 ?? '说话人', 实体类别: '人称' },
      听话人: { key: 'reader', 概念原型: 输入.风格.听话人称呼 ?? '读者', 实体类别: '人称' },
      权力差: 输入.风格.权力差,
      社交距离: 输入.风格.社交距离,
    },
  }
}

async function 默认应用理论<
  前置需求 extends Record<string, unknown>,
  新增产出 extends Record<string, unknown>,
  当前IR extends 前置需求,
>(ir: 当前IR, 理论: 语言学理论<前置需求, 新增产出>): Promise<Omit<当前IR, keyof 新增产出> & 新增产出> {
  return 叠加IR(ir, await 理论.应用(ir))
}

/**
 * 依次推进各平权语言学理论，将基础 IR 演进为完整 IR。
 * 供直出流水线、逐段流水线与反向委托会话共用，确保规划语义与校验契约完全一致。
 */
export async function 构建完整IR(输入: {
  基础ir: 基础IR
  风格: 风格参数配置
  模型: 模型调用器
  应用理论?: 理论执行器 | undefined
}): Promise<完整IR> {
  let 应用 = 输入.应用理论 ?? 默认应用理论
  let 人设 = 提取人设参数(输入.风格)

  let ir1 = await 应用(输入.基础ir, new 内容构建理论({ 模型: 输入.模型, 参数: 输入.风格.内容 }))
  let ir2 = 叠加IR(ir1, { 语境: { ...ir1.语境, 语场话题: ir1.内容.获得核心话题() } })
  let ir3 = await 应用(ir2, new 话语组织理论({ 人设, 模型: 输入.模型, 参数: 输入.风格.话语 }))
  let ir4 = await 应用(ir3, new 礼貌策略理论({ 人设, 模型: 输入.模型, 参数: 输入.风格.礼貌 }))
  let ir5 = await 应用(ir4, new 言语行为理论({ 人设, 模型: 输入.模型, 参数: 输入.风格.言语行为 }))
  let ir6 = await 应用(ir5, new 评价与级差理论({ 人设, 模型: 输入.模型, 参数: 输入.风格.评价 }))
  let ir7 = await 应用(ir6, new 信息裁剪理论({ 人设, 模型: 输入.模型, 参数: 输入.风格.裁剪 }))
  let ir8 = await 应用(ir7, new 修辞扩展理论({ 人设, 模型: 输入.模型, 参数: 输入.风格.扩展 }))
  let ir9 = await 应用(ir8, new 信息结构理论({ 人设, 模型: 输入.模型, 参数: 输入.风格.信息结构 }))
  let ir10 = await 应用(ir9, new 词汇映射理论({ 人设, 模型: 输入.模型, 参数: 输入.风格.词汇 }))
  return await 应用(
    ir10,
    new 韵律封装理论({ 典型句长区间: 输入.风格.韵律.典型句长区间, 偏好结尾标点: 输入.风格.韵律.偏好结尾标点 }),
  )
}

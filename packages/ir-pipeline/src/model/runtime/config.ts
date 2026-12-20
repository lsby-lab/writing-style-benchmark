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

export type 自主写作模型配置 = {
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
  })
  .strict()

export type 人设参数配置 = z.infer<typeof 人设参数Schema>

export let 成文排版参数Schema = z
  .object({
    输出标题: z.boolean().describe('是否在最终成文中输出标题'),
    段落分隔符: z.string().describe('片段之间的拼接分隔符'),
  })
  .strict()

export type 成文排版参数配置 = z.infer<typeof 成文排版参数Schema>

type 可空字段对象<T extends z.ZodRawShape> = z.ZodObject<{ [K in keyof T]: z.ZodNullable<T[K]> }>

function 转可空理论块<T extends z.ZodRawShape>(schema: z.ZodObject<T>): z.ZodNullable<可空字段对象<T>> {
  let 源形状 = schema.shape as unknown as Record<string, z.ZodType>
  let 新形状: Record<string, z.ZodType> = {}
  for (let [键, 字段Schema] of Object.entries(源形状)) {
    新形状[键] = 字段Schema instanceof z.ZodNullable ? 字段Schema : 字段Schema.nullable()
  }
  return (z.object(新形状).strict() as unknown as 可空字段对象<T>).nullable()
}

export let 理论参数集Schema = z
  .object({
    语域: 转可空理论块(语域理论.参数Schema),
    内容: 转可空理论块(内容构建理论.参数Schema),
    话语: 转可空理论块(话语组织理论.参数Schema),
    礼貌: 转可空理论块(礼貌策略理论.参数Schema),
    行为: 转可空理论块(言语行为理论.参数Schema),
    评价: 转可空理论块(评价与级差理论.参数Schema),
    裁剪: 转可空理论块(信息裁剪理论.参数Schema),
    扩展: 转可空理论块(修辞扩展理论.参数Schema),
    结构: 转可空理论块(信息结构理论.参数Schema),
    词汇: 转可空理论块(词汇映射理论.参数Schema),
    韵律: 转可空理论块(韵律封装理论.参数Schema),
  })
  .strict()

export type 理论参数集配置 = z.infer<typeof 理论参数集Schema>

/** 提取用户显式设置的非 null 理论参数约束（忽略为 null 的理论块与字段）。 */
export function 提取有效理论约束(理论: 理论参数集配置): Record<string, Record<string, unknown>> {
  let 有效: Record<string, Record<string, unknown>> = {}
  for (let [理论名, 参数块] of Object.entries(理论)) {
    if (参数块 === null) continue
    let 非空字段: Record<string, unknown> = {}
    for (let [字段名, 值] of Object.entries(参数块)) {
      if (值 !== null) {
        非空字段[字段名] = 值
      }
    }
    if (Object.keys(非空字段).length > 0) {
      有效[理论名] = 非空字段
    }
  }
  return 有效
}

/** 由全局通用人设底座与可显式置 null 的理论参数集拼装而成的风格参数协议。 */
export let 风格参数Schema = z
  .object({
    人设: 人设参数Schema,
    理论: 理论参数集Schema,
    成文排版: 成文排版参数Schema.describe('成文排版格式与表层修辞约束配置'),
  })
  .strict()

export type 风格参数配置 = z.infer<typeof 风格参数Schema>

export type 自主写作配置 = { 模型?: 自主写作模型配置 | undefined; 风格参数: 风格参数配置 }

export type 可序列化写作配置 = {
  模型?: (Omit<自主写作模型配置, '密钥'> & { 密钥: string }) | undefined
  风格参数: 风格参数配置
}

/** 生成可安全克隆且不含明文密钥和函数引用的配置快照，供复现信息与基线记录使用。 */
export function 脱敏写作配置(配置: 自主写作配置): 可序列化写作配置 {
  let 结果: 可序列化写作配置 = { 风格参数: structuredClone(配置.风格参数) }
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

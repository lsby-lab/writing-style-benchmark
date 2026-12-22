import { z } from 'zod'
import { 序列化话轮注解, type 言语呈现注解, type 话轮注解 } from '../ir/ir.js'
import type { 讲述计划, 话语单元 } from '../ir/narration-plan.js'
import { 规划错误, type 规划问题 } from '../ir/plan-errors.js'
import type { 发声者 } from '../ir/speaker.js'
import {
  要求产物,
  要求发声者对象,
  语言学理论,
  type 模型调用器,
  type 理论定义,
  type 理论说明书,
} from './type/theory-types.js'

export let 呈现方式Schema = z.enum([
  '叙述者概述',
  '叙述者转述言语行为',
  '间接引语',
  '自由间接引语',
  '直接引语',
  '自由直接引语',
])

export type 言语呈现理论输入 = Readonly<{
  讲述: 讲述计划
  发声者: 发声者
  有叙述者: boolean
  目标单元列表: readonly 话语单元[]
  话轮?: ReadonlyMap<话语单元, 话轮注解> | undefined
}>
export type 言语呈现理论配置 = Readonly<{ 模型: 模型调用器; 参数: 言语呈现理论参数 }>
export type 言语呈现理论产出 = Readonly<{ 言语呈现: ReadonlyMap<话语单元, 言语呈现注解> }>

export let 言语呈现理论参数Schema = z
  .object({
    主要呈现方式: 呈现方式Schema.describe(
      '这个人物的话多数时候怎样出现在文本里，按叙述者介入由强到弱排列：叙述者概述（只说他说了话）、叙述者转述言语行为（说出他做了什么言语行为及大意）、间接引语（他说……）、自由间接引语（不加引述语，用叙述者的人称与时态带出他的话）、直接引语（他说：“……”）、自由直接引语（不加引述语，原样给出他的话）',
    ),
    变化幅度: z
      .enum(['始终如一', '偶有变化', '随轻重变化'])
      .describe('是否在主要方式之外换用其他方式：随轻重变化指要紧的话直接给出，次要的话由叙述者带过'),
  })
  .strict()

export type 言语呈现理论参数 = z.infer<typeof 言语呈现理论参数Schema>

export let 言语呈现决策Schema = z
  .object({
    单元决策: z.array(z.object({ 话语单元key: z.string().trim().min(1), 呈现方式: 呈现方式Schema }).strict()).min(1),
  })
  .strict()

/**
 * 【学术理论】基于 Leech & Short《Style in Fiction》的言语呈现尺度：从叙述者概述、转述言语行为、间接引语、
 * 自由间接引语到直接引语与自由直接引语，叙述者介入逐级减弱。
 * 为人物的话语单元决定呈现方式；文本没有叙述者时，人物的话只能原样出现。
 */
export class 言语呈现理论 extends 语言学理论<言语呈现理论输入, 言语呈现理论产出> {
  public static readonly 参数Schema = 言语呈现理论参数Schema
  public static readonly 说明书: 理论说明书 = {
    标识: '言语呈现',
    依据: 'Leech & Short《Style in Fiction》言语与思想呈现尺度',
    解决的问题: '人物的话是原样引出，还是由叙述者转述、概括，叙述者在其中介入多少',
    适用情形: '文本既有叙述者又有人物说话，例如小说、散文中的对话',
    不必使用的情形: '没有叙述者的文本（台词、剧本），人物的话只能原样出现',
    作用范围: '发声者',
    可作用类别: ['人物'],
    读取: '讲述计划中该人物的话语单元；有话轮时读取对话的衔接与应答',
    写入: '言语呈现',
    硬依赖: ['叙事结构'],
    软依赖: ['话轮'],
  }

  /** 依据决策构造呈现表：覆盖全部目标单元；没有叙述者时只允许自由直接引语。 */
  public static 从决策构造表(
    目标单元列表: readonly 话语单元[],
    有叙述者: boolean,
    决策: readonly { 单元: 话语单元; 呈现方式: 言语呈现注解['呈现方式'] }[],
  ): ReadonlyMap<话语单元, 言语呈现注解> {
    let 目标 = new Set(目标单元列表)
    let 表 = new Map<话语单元, 言语呈现注解>()
    let 问题: 规划问题[] = []
    for (let 项 of 决策) {
      let 位置 = `话语单元 ${项.单元.key}`
      if (目标.has(项.单元) === false) 问题.push({ 位置, 原因: '不属于本次需要决策的单元' })
      else if (表.has(项.单元)) 问题.push({ 位置, 原因: '重复的呈现决策' })
      else if (有叙述者 === false && 项.呈现方式 !== '自由直接引语')
        问题.push({ 位置, 原因: '文本没有叙述者，人物的话只能以自由直接引语出现' })
      else 表.set(项.单元, { 呈现方式: 项.呈现方式 })
    }
    for (let 单元 of 目标单元列表) {
      if (表.has(单元) === false) 问题.push({ 位置: `话语单元 ${单元.key}`, 原因: '缺少呈现决策' })
    }
    if (问题.length > 0) throw new 规划错误(问题)
    return 表
  }

  public readonly 名称 = '言语呈现理论'
  private readonly 参数: 言语呈现理论参数
  private readonly 模型: 模型调用器

  public constructor(配置: 言语呈现理论配置) {
    super()
    this.参数 = 言语呈现理论参数Schema.parse(配置.参数)
    this.模型 = 配置.模型
  }

  public async 应用(ir: 言语呈现理论输入): Promise<言语呈现理论产出> {
    if (ir.有叙述者 === false) {
      return {
        言语呈现: 言语呈现理论.从决策构造表(
          ir.目标单元列表,
          false,
          ir.目标单元列表.map((单元) => ({ 单元, 呈现方式: '自由直接引语' as const })),
        ),
      }
    }
    let 单元摘要 = ir.目标单元列表.map((单元) => {
      let 话轮 = ir.话轮?.get(单元)
      return {
        话语单元key: 单元.key,
        听话人: 单元.听话人?.名称 ?? '读者或观众',
        附带言语: 单元.附带言语,
        命题: 单元.提及列表.map((提及) => 提及.命题.key),
        ...(话轮 === undefined ? {} : { 话轮: 序列化话轮注解(话轮) }),
      }
    })
    let 言语呈现 = await this.模型.调用JSON(
      `言语呈现决策（${ir.发声者.名称}）`,
      '你是叙事文体决策器，只输出人物话语单元的呈现方式。',
      [
        `人物：${JSON.stringify(ir.发声者)}`,
        `言语呈现参数：${JSON.stringify(this.参数)}`,
        `讲述计划：${JSON.stringify(ir.讲述.导出快照())}`,
        `待决策单元（只为这些单元决策）：${JSON.stringify(单元摘要)}`,
        '【理论原理】Leech & Short 把人物言语的呈现排成一条尺度，叙述者介入由强到弱：叙述者概述只交代说了话；叙述者转述言语行为交代他做了什么言语行为与大意；间接引语用叙述者的人称与时态转述内容；自由间接引语省去引述语，在叙述中带出人物的口吻；直接引语加引述语原样引出；自由直接引语省去引述语原样给出。越靠近直接一端，人物的口吻越完整地保留；越靠近叙述者一端，叙述节奏越紧凑。',
        `主要呈现方式「${this.参数.主要呈现方式}」，变化幅度「${this.参数.变化幅度}」。`,
        `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(言语呈现决策Schema))}`,
      ].join('\n'),
      言语呈现决策Schema.transform((决策) =>
        言语呈现理论.从决策构造表(
          ir.目标单元列表,
          true,
          决策.单元决策.map((项) => ({ 单元: ir.讲述.获得单元(项.话语单元key), 呈现方式: 项.呈现方式 })),
        ),
      ),
    )
    return { 言语呈现 }
  }
}

export let 言语呈现理论定义: 理论定义<言语呈现理论参数> = {
  说明书: 言语呈现理论.说明书,
  参数Schema: 言语呈现理论参数Schema,
  执行: async ({ ir, 参数, 作用对象, 模型 }) => {
    let 发声者key = 要求发声者对象(作用对象, '言语呈现')
    let 发声者值 = ir.发声者.获得(发声者key)
    if (发声者值.类别 !== '人物') throw new Error(`言语呈现只作用于人物，「${发声者值.名称}」是${发声者值.类别}`)
    let 讲述 = 要求产物(ir.讲述, '言语呈现', '讲述')
    let 目标单元列表 = 讲述.获得发声者单元列表(发声者key)
    if (目标单元列表.length === 0) return { 言语呈现: new Map() }
    let 产出 = await new 言语呈现理论({ 模型, 参数 }).应用({
      讲述,
      发声者: 发声者值,
      有叙述者: ir.发声者.获得列表().some((值) => 值.类别 === '叙述者'),
      目标单元列表,
      话轮: ir.话轮,
    })
    return { 言语呈现: 产出.言语呈现 }
  },
}

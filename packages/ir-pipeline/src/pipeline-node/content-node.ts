import { z } from 'zod'
import type {
  世界模型,
  事件,
  内容关系,
  原子命题,
  发声者,
  命题语义,
  时间范围,
  话语实体,
  题元角色,
} from '../model/ir/ir.js'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'
import { 构建传递闭包 } from '../tools/tools.js'

let 标识Schema = z.string().trim().min(1)
let 题元角色Schema = z.enum(['施事', '受事', '与事', '工具', '处所', '原因', '目标'])
let 命题算子Schema = z.enum(['否定', '可能', '必然'])
let 先后Schema = z.object({ 先key: 标识Schema, 后key: 标识Schema }).strict()

let 命题语义Schema = z
  .object({ 谓词: 标识Schema, 论元: z.array(z.object({ 角色: 题元角色Schema, 实体key: 标识Schema }).strict()) })
  .strict()

let 内容输出Schema = z
  .object({
    发声者列表: z
      .array(
        z
          .object({
            名称: 标识Schema,
            类别: z.enum(['人物', '叙述者', '舞台说明']),
            描述: 标识Schema,
            说话方式: 标识Schema,
          })
          .strict(),
      )
      .min(1),
    核心话题: 标识Schema,
    实体列表: z
      .array(
        z
          .object({ key: 标识Schema, 概念原型: 标识Schema, 实体类别: z.enum(['人称', '事物', '抽象概念', '事件']) })
          .strict(),
      )
      .min(1),
    时间范围列表: z.array(z.object({ key: 标识Schema, 说明: 标识Schema }).strict()).min(1),
    事件列表: z.array(z.object({ key: 标识Schema, 核心发生: 命题语义Schema, 时间范围key: 标识Schema }).strict()),
    命题列表: z.array(
      z.discriminatedUnion('类型', [
        z
          .object({ key: 标识Schema, 算子: z.array(命题算子Schema), 类型: z.literal('事件断言'), 事件key: 标识Schema })
          .strict(),
        z
          .object({
            key: 标识Schema,
            算子: z.array(命题算子Schema),
            类型: z.literal('时限状态'),
            语义: 命题语义Schema,
            有效范围key: 标识Schema,
          })
          .strict(),
        z
          .object({ key: 标识Schema, 算子: z.array(命题算子Schema), 类型: z.literal('一般判断'), 语义: 命题语义Schema })
          .strict(),
      ]),
    ),
    事件先后: z.array(先后Schema),
    范围先后: z.array(先后Schema),
    范围包含: z.array(z.object({ 外key: 标识Schema, 内key: 标识Schema }).strict()),
    内容关系列表: z
      .array(
        z
          .object({ 源key: 标识Schema, 目标key: 标识Schema, 关系: z.enum(['因果', '条件']), 反事实: z.boolean() })
          .strict(),
      )
      .describe('源key 与目标key 必须引用命题列表中的 key，不能填事件或实体 key'),
  })
  .strict()

type 内容输出数据 = z.infer<typeof 内容输出Schema>

export let 内容构建参数Schema = z
  .object({
    约定发声者列表: z
      .array(标识Schema)
      .min(1)
      .describe('组图时约定的全部发声者名称列表，内容构建节点必须严格按此名单建出对应的发声者与人物实体'),
    事件颗粒度: z
      .enum(['宏观概括', '均衡叙事', '微观细致'])
      .describe('事件拆解的细密程度：宏观概括只留关键节点，微观细致把细小动作与状态变化分别建成事件'),
    闲笔数量区间: z
      .tuple([z.number().int().nonnegative(), z.number().int().positive()])
      .nullable()
      .describe('不参与主线因果的感官或细节条数区间；null 表示不安排闲笔'),
    转写去修辞: z
      .boolean()
      .describe('改写已有文本时，是否剥离比喻、夸张与空洞抽象说法，只保留字面含义；非改写填 false'),
  })
  .strict()

export type 内容构建参数 = z.infer<typeof 内容构建参数Schema>

/**
 * 内容构建节点是流水线的入口节点，负责把自然语言写作指令解析为发声者集合与世界模型。
 * 理论基础：经典 NLG 的内容规划（Content Determination）阶段、新戴维森事件语义
 * （Neo-Davidsonian Event Semantics，原子事件+题元角色+外置算子）、时间区间拓扑，
 * 以及转写去修辞所用的 Lakoff & Johnson 概念隐喻理论（Conceptual Metaphor Theory）。
 * 里面保存了内容颗粒度、闲笔与去修辞参数，以及模型调用器。
 * 可以通过它执行语义规划、校验发声者与时空拓扑一致性，并在校验失败时带着具体问题自动修复。
 */
export class 内容构建节点 extends 流水线节点<内容构建参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '内容构建',
    依据: '经典 NLG 内容规划；新戴维森事件语义与时间区间拓扑；Lakoff & Johnson 概念隐喻理论（去修辞还原）',
    解决的问题: '从自然语言任务中识别发声各方，并构建独立于讲述方式的世界层（实体、时间、事件、命题与逻辑关系）',
    适用情形: '所有写作流水线的起点，接收自然语言指令并输出初始中间表示',
    输入: { 形态: '自然语言' },
    输出: { 形态: '中间表示', 槽位: ['发声者们', '世界'] },
  }
  public override readonly 最多修复次数 = 2
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(内容构建参数Schema, 原始参数)
    this.模型 = this.包装模型(模型)
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    let 任务文本 = this.要求自然语言(输入)
    return this.规划内容(任务文本, [])
  }

  protected override 检查(_输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '中间表示') return ['产出形态必须为中间表示']
    let { 发声者们, 世界 } = 产出.ir
    let 问题: string[] = []
    if (发声者们.length === 0) 问题.push('至少需要一个发声者')
    if (世界 === undefined) {
      问题.push('缺少世界模型')
      return 问题
    }
    if (发声者们.filter((者) => 者.类别 === '舞台说明').length > 1) {
      问题.push('舞台说明最多只能有一个')
    }
    let 名称集合 = new Set<string>()
    for (let 者 of 发声者们) {
      if (名称集合.has(者.名称)) 问题.push(`发声者名称重复：${者.名称}`)
      名称集合.add(者.名称)
      if (者.类别 === '人物' && 者.对应实体 === undefined) {
        问题.push(`人物发声者「${者.名称}」在世界实体列表中缺少对应的人称实体`)
      }
    }
    for (let 约定名称 of this.参数.约定发声者列表) {
      if (名称集合.has(约定名称) === false) {
        问题.push(`缺少约定发声者「${约定名称}」`)
      }
    }
    for (let 实际名称 of 名称集合) {
      if (this.参数.约定发声者列表.includes(实际名称) === false) {
        问题.push(`出现了未在约定名单中的发声者「${实际名称}」`)
      }
    }
    return 问题
  }

  protected override async 修复(输入: 节点输入, _上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出> {
    let 任务文本 = this.要求自然语言(输入)
    return this.规划内容(任务文本, 问题列表)
  }

  private async 规划内容(任务文本: string, 修复意见: readonly string[]): Promise<节点产出> {
    let 颗粒度提示 =
      this.参数.事件颗粒度 === '宏观概括'
        ? '事件拆解保持「宏观概括」：聚合连续阶段动作，只保留关键节点事件。'
        : this.参数.事件颗粒度 === '微观细致'
          ? '事件拆解保持「微观细致」：将细微动作、停顿与状态变化分别独立建事件并连接先后。'
          : '事件拆解保持「均衡叙事」：按自然动作节拍划分事件粒度。'

    let 闲笔区间 = this.参数.闲笔数量区间
    let 提示 = [
      `写作任务：${任务文本}`,
      `内容构建参数：${JSON.stringify(this.参数)}`,
      `必须严格使用以下发声者名称列表（不得增删或改名）：${this.参数.约定发声者列表.join('、')}。`,
      '请先为约定名单中的每一方确定类别（人物、叙述者或舞台说明）、描述与说话方式，再构建独立于讲述方式的世界层（实体、时间范围、事件、命题与逻辑关系）。',
      '每个人物发声者在实体列表中必须有一个对应的人称实体，且概念原型与发声者名称相同。',
      '事件列表中的每一个事件，在命题列表中至少要有一条「事件断言」命题引用它，不得留下没有命题承载的孤立事件。',
      '人物开口说话这件事属于讲述层，不建成以“说/问/回答”为谓词的事件；话里涉及的事实、看法与请求按其本身建成事件或命题。',
      颗粒度提示,
      ...(闲笔区间 === null
        ? []
        : [`闲笔 ${String(闲笔区间[0])}～${String(闲笔区间[1])} 条：构思不参与主线因果的感官或细节。`]),
      ...(this.参数.转写去修辞 ? ['已开启「转写去修辞」：剥离原文比喻、夸张与修辞性否定，只还原字面真实含义。'] : []),
      ...(修复意见.length === 0 ? [] : [`上次生成存在以下问题，请一并修正：${修复意见.join('；')}`]),
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(内容输出Schema))}`,
    ].join('\n')

    let 水合 = await this.模型.调用JSON(
      '内容构建',
      '你是形式语义与发声角色规划器。负责从自然语言任务提取发声各方与纯粹的世界层语义模型。',
      提示,
      内容输出Schema.transform((数据) => this.水合输出(数据)),
    )

    return { 形态: '中间表示', ir: { 任务摘要: 任务文本, 发声者们: 水合.发声者们, 世界: 水合.世界 } }
  }

  private 水合输出(数据: 内容输出数据): Readonly<{ 发声者们: readonly 发声者[]; 世界: 世界模型 }> {
    let 错误: string[] = []
    let 实体索引 = new Map<string, 话语实体>()
    for (let 项 of 数据.实体列表) {
      if (实体索引.has(项.key)) 错误.push(`重复实体 key：${项.key}`)
      实体索引.set(项.key, Object.freeze({ 概念原型: 项.概念原型, 实体类别: 项.实体类别 }))
    }

    let 范围索引 = new Map<string, 时间范围>()
    for (let 项 of 数据.时间范围列表) {
      if (范围索引.has(项.key)) 错误.push(`重复时间范围 key：${项.key}`)
      范围索引.set(项.key, Object.freeze({ 说明: 项.说明 }))
    }

    let 水合语义 = (语义: z.infer<typeof 命题语义Schema>, 位置: string): 命题语义 => {
      let 论元表: Partial<Record<题元角色, 话语实体>> = {}
      for (let 论元 of 语义.论元) {
        let 实体 = 实体索引.get(论元.实体key)
        if (实体 === undefined) {
          错误.push(`${位置} 引用了不存在的实体：${论元.实体key}`)
          continue
        }
        if (论元表[论元.角色] !== undefined) {
          错误.push(`${位置} 题元角色「${论元.角色}」重复`)
          continue
        }
        论元表[论元.角色] = 实体
      }
      return Object.freeze({ 谓词: 语义.谓词, 论元表: Object.freeze(论元表) })
    }

    let 事件索引 = new Map<string, 事件>()
    for (let 项 of 数据.事件列表) {
      if (事件索引.has(项.key)) 错误.push(`重复事件 key：${项.key}`)
      let 范围 = 范围索引.get(项.时间范围key)
      if (范围 === undefined) {
        错误.push(`事件 ${项.key} 引用了不存在的时间范围：${项.时间范围key}`)
        continue
      }
      事件索引.set(项.key, Object.freeze({ 核心发生: 水合语义(项.核心发生, `事件 ${项.key}`), 时间范围: 范围 }))
    }

    let 命题索引 = new Map<string, 原子命题>()
    for (let 项 of 数据.命题列表) {
      if (命题索引.has(项.key)) 错误.push(`重复命题 key：${项.key}`)
      let 算子 = Object.freeze([...项.算子])
      switch (项.类型) {
        case '事件断言': {
          let 事件项 = 事件索引.get(项.事件key)
          if (事件项 === undefined) 错误.push(`命题 ${项.key} 引用了不存在的事件：${项.事件key}`)
          else 命题索引.set(项.key, Object.freeze({ 算子, 类型: '事件断言', 事件: 事件项 }))
          break
        }
        case '时限状态': {
          let 范围 = 范围索引.get(项.有效范围key)
          if (范围 === undefined) 错误.push(`命题 ${项.key} 引用了不存在的时间范围：${项.有效范围key}`)
          else
            命题索引.set(
              项.key,
              Object.freeze({ 算子, 类型: '时限状态', 语义: 水合语义(项.语义, `命题 ${项.key}`), 有效范围: 范围 }),
            )
          break
        }
        case '一般判断':
          命题索引.set(项.key, Object.freeze({ 算子, 类型: '一般判断', 语义: 水合语义(项.语义, `命题 ${项.key}`) }))
          break
      }
    }

    let 取边 = <T>(表: ReadonlyMap<string, T>, 键: string, 描述: string): T | undefined => {
      let 值 = 表.get(键)
      if (值 === undefined) 错误.push(`${描述}引用了不存在的 key：${键}`)
      return 值
    }

    let 范围包含边: Array<[时间范围, 时间范围]> = []
    for (let 边 of 数据.范围包含) {
      let 外 = 取边(范围索引, 边.外key, '范围包含')
      let 内 = 取边(范围索引, 边.内key, '范围包含')
      if (外 !== undefined && 内 !== undefined) 范围包含边.push([外, 内])
    }

    let 范围先后边: Array<[时间范围, 时间范围]> = []
    for (let 边 of 数据.范围先后) {
      let 先 = 取边(范围索引, 边.先key, '范围先后')
      let 后 = 取边(范围索引, 边.后key, '范围先后')
      if (先 !== undefined && 后 !== undefined) 范围先后边.push([先, 后])
    }

    let 事件先后边: Array<[事件, 事件]> = []
    for (let 边 of 数据.事件先后) {
      let 先 = 取边(事件索引, 边.先key, '事件先后')
      let 后 = 取边(事件索引, 边.后key, '事件先后')
      if (先 !== undefined && 后 !== undefined) 事件先后边.push([先, 后])
    }

    let 关系们: 内容关系[] = []
    for (let 项 of 数据.内容关系列表) {
      let 源 = 取边(命题索引, 项.源key, '内容关系（须填命题key）')
      let 目标 = 取边(命题索引, 项.目标key, '内容关系（须填命题key）')
      if (源 === undefined || 目标 === undefined) continue
      if (源 === 目标) 错误.push('内容关系不能连接同一命题')
      if (项.反事实 && 项.关系 !== '条件') 错误.push('反事实仅适用于条件关系')
      关系们.push(Object.freeze({ 源命题: 源, 目标命题: 目标, 关系: 项.关系, 反事实: 项.反事实 }))
    }

    let 已断言事件key = new Set(数据.命题列表.filter((项) => 项.类型 === '事件断言').map((项) => 项.事件key))
    for (let 项 of 数据.事件列表) {
      if (已断言事件key.has(项.key) === false) {
        错误.push(`事件「${项.key}」（${项.核心发生.谓词}）未在命题列表中建立「事件断言」命题`)
      }
    }

    if (错误.length > 0) throw new Error(`内容输出校验失败：\n${错误.join('\n')}`)

    let 范围们 = Object.freeze([...范围索引.values()])
    let 事件们 = Object.freeze([...事件索引.values()])
    let 实体们 = Object.freeze([...实体索引.values()])
    let 命题们 = Object.freeze([...命题索引.values()])

    let 范围包含传递 = 构建传递闭包(范围们, 范围包含边, 错误, '范围包含')
    let 范围先后传递 = 构建传递闭包(范围们, 范围先后边, 错误, '范围先后')

    let 范围包含 = (外: 时间范围, 内: 时间范围): boolean => 外 === 内 || 范围包含传递.get(外)?.has(内) === true
    let 范围先于 = (先: 时间范围, 后: 时间范围): boolean => {
      for (let 外先 of 范围们) {
        for (let 外后 of 范围们) {
          if (范围包含(外先, 先) && 范围包含(外后, 后) && 范围先后传递.get(外先)?.has(外后) === true) return true
        }
      }
      return false
    }

    for (let 外 of 范围们) {
      for (let 内 of 范围们) {
        if (范围包含(外, 内) && (范围先于(外, 内) || 范围先于(内, 外))) {
          错误.push(`范围「${外.说明}」与「${内.说明}」的包含关系与先后关系冲突`)
        }
      }
    }

    let 下推边: Array<[时间范围, 时间范围]> = []
    for (let 先 of 范围们) {
      for (let 后 of 范围们) {
        if (范围先于(先, 后)) 下推边.push([先, 后])
      }
    }
    范围先后传递 = 构建传递闭包(范围们, 下推边, 错误, '推导范围先后')

    for (let 先 of 事件们) {
      for (let 后 of 事件们) {
        if (范围先于(先.时间范围, 后.时间范围)) 事件先后边.push([先, 后])
      }
    }
    let 事件先后传递 = 构建传递闭包(事件们, 事件先后边, 错误, '事件先后')

    if (错误.length > 0) throw new Error(`世界模型拓扑校验失败：\n${错误.join('\n')}`)

    let 发声者们: 发声者[] = 数据.发声者列表.map((项) => {
      switch (项.类别) {
        case '人物': {
          let 对应实体 = 实体们.find((实体) => 实体.概念原型 === 项.名称 && 实体.实体类别 === '人称')
          return Object.freeze({ 名称: 项.名称, 描述: 项.描述, 说话方式: 项.说话方式, 类别: '人物', 对应实体 })
        }
        case '叙述者':
          return Object.freeze({ 名称: 项.名称, 描述: 项.描述, 说话方式: 项.说话方式, 类别: '叙述者' })
        case '舞台说明':
          return Object.freeze({ 名称: 项.名称, 描述: 项.描述, 说话方式: 项.说话方式, 类别: '舞台说明' })
      }
    })

    let 范围包含关系 = 范围们.flatMap((外) =>
      [...(范围包含传递.get(外) ?? [])].filter((内) => 内 !== 外).map((内) => ({ 外, 内 })),
    )
    let 范围先后关系 = 范围们.flatMap((先) => [...(范围先后传递.get(先) ?? [])].map((后) => ({ 先, 后 })))
    let 事件先后关系 = 事件们.flatMap((先) => [...(事件先后传递.get(先) ?? [])].map((后) => ({ 先, 后 })))

    let 世界: 世界模型 = {
      核心话题: 数据.核心话题,
      实体们,
      时间范围们: 范围们,
      事件们,
      命题们,
      关系们,
      范围包含关系,
      范围先后关系,
      事件先后关系,
    }

    return Object.freeze({ 发声者们: Object.freeze(发声者们), 世界 })
  }
}

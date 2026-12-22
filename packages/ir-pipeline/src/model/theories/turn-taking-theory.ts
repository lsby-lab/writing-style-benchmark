import { z } from 'zod'
import type { 话轮注解 } from '../ir/ir.js'
import type { 讲述计划, 话语单元 } from '../ir/narration-plan.js'
import { 规划错误, type 规划问题 } from '../ir/plan-errors.js'
import { 要求产物, 语言学理论, type 模型调用器, type 理论定义, type 理论说明书 } from './type/theory-types.js'

export type 话轮理论输入 = Readonly<{ 讲述: 讲述计划 }>
export type 话轮理论配置 = Readonly<{ 模型: 模型调用器; 参数: 话轮理论参数 }>
export type 话轮理论产出 = Readonly<{ 话轮: ReadonlyMap<话语单元, 话轮注解> }>

let 相邻对类型Schema = z.enum([
  '问候-回应',
  '提问-回答',
  '请求-应允或拒绝',
  '提议-接受或拒绝',
  '评价-赞同或反对',
  '告知-确认',
])

export let 话轮理论参数Schema = z
  .object({
    衔接倾向: z
      .enum(['紧接为主', '常有停顿', '常有抢话打断'])
      .describe(
        '换人说话时的衔接：紧接为主是一句接一句；常有停顿是接话前常有迟疑或冷场；常有抢话打断是常在对方没说完时插进来',
      ),
    应答倾向: z
      .enum(['多为优先应答', '优先与非优先并存', '多为非优先应答'])
      .describe(
        '回应对方时顺着说还是拧着说：优先应答是接受、赞同、应允；非优先应答是拒绝、反对、推脱，通常带迟疑与缓冲',
      ),
  })
  .strict()

export type 话轮理论参数 = z.infer<typeof 话轮理论参数Schema>

export let 话轮决策Schema = z
  .object({
    单元决策: z
      .array(
        z
          .object({
            话语单元key: z.string().trim().min(1),
            话轮分配: z.enum(['当前说话人指定下一位', '下一位自选', '当前说话人继续']),
            衔接: z.enum(['紧接', '停顿后接', '抢话打断']),
            相邻对位置: z.enum(['前件', '后件', '不成对']),
            相邻对类型: 相邻对类型Schema.nullable(),
            回应单元key: z.string().trim().min(1).nullable(),
            应答倾向: z.enum(['优先应答', '非优先应答']).nullable(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

type 话轮决策 = z.infer<typeof 话轮决策Schema>

/**
 * 【学术理论】基于 Sacks, Schegloff & Jefferson (1974) 的话轮转换系统、Schegloff & Sacks (1973) 的相邻对，
 * 以及 Pomerantz (1984) 的优先结构。为每个话语单元标注话轮如何分配与衔接、是否构成相邻对，
 * 以及作为后件时是优先应答还是非优先应答，并校验后件确实回应了更早的、另一方说出的前件。
 */
export class 话轮理论 extends 语言学理论<话轮理论输入, 话轮理论产出> {
  public static readonly 参数Schema = 话轮理论参数Schema
  public static readonly 说明书: 理论说明书 = {
    标识: '话轮',
    依据: 'Sacks, Schegloff & Jefferson (1974) 话轮转换；Schegloff & Sacks (1973) 相邻对；Pomerantz (1984) 优先结构',
    解决的问题:
      '对话中谁接谁的话、怎么接（紧接、停顿、打断），哪些话成对出现（问与答、请求与应允），回应是顺着说还是拧着说',
    适用情形: '文本中有两个及以上发声者你来我往地对话',
    不必使用的情形: '只有一个发声者，或各方没有直接对话',
    作用范围: '整篇',
    读取: '讲述计划中的话语单元及其发声者、听话人',
    写入: '话轮',
    硬依赖: ['叙事结构'],
    软依赖: [],
  }

  /** 依据决策构造话轮表：每个单元恰好一条决策，后件回应更早的、另一方说出的同类前件。 */
  public static 从决策构造表(讲述: 讲述计划, 决策: 话轮决策): ReadonlyMap<话语单元, 话轮注解> {
    let 单元列表 = 讲述.获得单元列表()
    let 序号表 = new Map(单元列表.map((单元, 序号) => [单元, 序号]))
    let 表 = new Map<话语单元, 话轮注解>()
    let 问题: 规划问题[] = []
    let 前件类型 = new Map<话语单元, z.infer<typeof 相邻对类型Schema>>()
    for (let 项 of 决策.单元决策) {
      if (项.相邻对位置 === '前件' && 项.相邻对类型 !== null) 前件类型.set(讲述.获得单元(项.话语单元key), 项.相邻对类型)
    }
    for (let 项 of 决策.单元决策) {
      let 位置 = `话语单元 ${项.话语单元key}`
      let 单元 = 讲述.获得单元(项.话语单元key)
      if (表.has(单元)) {
        问题.push({ 位置, 原因: '重复的话轮决策' })
        continue
      }
      let 回应单元 = 项.回应单元key === null ? null : 讲述.获得单元(项.回应单元key)
      switch (项.相邻对位置) {
        case '前件':
          if (项.相邻对类型 === null || 回应单元 !== null || 项.应答倾向 !== null)
            问题.push({ 位置, 原因: '前件须填相邻对类型，回应单元与应答倾向填 null' })
          break
        case '后件':
          if (回应单元 === null || 项.相邻对类型 === null || 项.应答倾向 === null) {
            问题.push({ 位置, 原因: '后件须填回应单元、相邻对类型与应答倾向' })
          } else {
            if ((序号表.get(回应单元) ?? Infinity) >= (序号表.get(单元) ?? -1))
              问题.push({ 位置, 原因: `回应单元 ${回应单元.key} 须在本单元之前` })
            if (回应单元.发声者 === 单元.发声者) 问题.push({ 位置, 原因: '后件须回应另一方说出的前件' })
            if (前件类型.get(回应单元) !== 项.相邻对类型)
              问题.push({ 位置, 原因: `回应单元 ${回应单元.key} 不是「${项.相邻对类型}」的前件` })
          }
          break
        case '不成对':
          if (项.相邻对类型 !== null || 回应单元 !== null || 项.应答倾向 !== null)
            问题.push({ 位置, 原因: '不成对的单元，相邻对类型、回应单元与应答倾向都填 null' })
          break
      }
      表.set(单元, {
        话轮分配: 项.话轮分配,
        衔接: 项.衔接,
        相邻对位置: 项.相邻对位置,
        相邻对类型: 项.相邻对类型,
        回应单元,
        应答倾向: 项.应答倾向,
      })
    }
    for (let 单元 of 单元列表) {
      if (表.has(单元) === false) 问题.push({ 位置: `话语单元 ${单元.key}`, 原因: '缺少话轮决策' })
    }
    if (问题.length > 0) throw new 规划错误(问题)
    return 表
  }

  public readonly 名称 = '话轮理论'
  private readonly 参数: 话轮理论参数
  private readonly 模型: 模型调用器

  public constructor(配置: 话轮理论配置) {
    super()
    this.参数 = 话轮理论参数Schema.parse(配置.参数)
    this.模型 = 配置.模型
  }

  public async 应用(ir: 话轮理论输入): Promise<话轮理论产出> {
    let 单元摘要 = ir.讲述
      .获得单元列表()
      .map((单元) => ({
        话语单元key: 单元.key,
        发声者: 单元.发声者.名称,
        听话人: 单元.听话人?.名称 ?? '读者或观众',
        附带言语: 单元.附带言语,
        命题: 单元.提及列表.map((提及) => 提及.命题.key),
      }))
    let 话轮 = await this.模型.调用JSON(
      '话轮决策',
      '你是会话分析决策器，只输出每个话语单元的话轮分配、衔接与相邻对标注。',
      [
        `话轮参数：${JSON.stringify(this.参数)}`,
        `讲述计划：${JSON.stringify(ir.讲述.导出快照())}`,
        `按讲出先后排列的话语单元：${JSON.stringify(单元摘要)}`,
        '【理论原理】',
        '1. Sacks, Schegloff & Jefferson (1974)：对话以话轮为单位轮换。下一位说话人或由当前说话人指定（提问、点名），或由下一位自选接话；无人接话时当前说话人可以继续。轮换时各方倾向于减少间隙与重叠，偏离这一点的停顿与抢话会被听出含义。',
        '2. Schegloff & Sacks (1973) 相邻对：问候与回应、提问与回答、请求与应允或拒绝等由不同说话人说出的一前一后两部分，前件使对应的后件成为下一步应有的回应。',
        '3. Pomerantz (1984) 优先结构：后件中接受、赞同、应允为优先应答，通常直接、及时；拒绝、反对、推脱为非优先应答，通常伴随迟疑、铺垫与缓冲。',
        `衔接倾向「${this.参数.衔接倾向}」，应答倾向「${this.参数.应答倾向}」：按这两个倾向分配各单元的衔接与后件的应答倾向。`,
        '为每个话语单元标注：话轮分配、衔接、相邻对位置（前件 / 后件 / 不成对）。前件填相邻对类型；后件填回应单元key（更早的、另一方说出的同类前件）、相邻对类型与应答倾向；不需要的字段填 null。叙述者与舞台说明单元通常不成对。',
        `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(话轮决策Schema))}`,
      ].join('\n'),
      话轮决策Schema.transform((决策) => 话轮理论.从决策构造表(ir.讲述, 决策)),
    )
    return { 话轮 }
  }
}

export let 话轮理论定义: 理论定义<话轮理论参数> = {
  说明书: 话轮理论.说明书,
  参数Schema: 话轮理论参数Schema,
  执行: async ({ ir, 参数, 模型 }) => {
    let 产出 = await new 话轮理论({ 模型, 参数 }).应用({ 讲述: 要求产物(ir.讲述, '话轮', '讲述') })
    return { 话轮: 产出.话轮 }
  },
}

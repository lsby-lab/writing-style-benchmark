import { z } from 'zod'
import {
  判断事件先后,
  判断范围先后,
  判断范围包含,
  描述命题,
  type 世界模型,
  type 事件,
  type 原子命题,
  type 叙事大纲,
  type 叙事大纲节拍,
  type 时间范围,
  type 进入方式,
} from '../model/ir/ir.js'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'
import { 建立编号表, 描述无效引用 } from '../tools/tools.js'

let 叙事功能Schema = z.enum(['点题', '指向', '进展', '评议', '结局', '尾声'])

let 大纲输出Schema = z
  .object({
    场景列表: z.array(z.object({ key: z.string().trim().min(1), 说明: z.string().trim().min(1) }).strict()).min(1),
    节拍列表: z
      .array(
        z
          .object({
            key: z.string().trim().min(1),
            场景key: z.string().trim().min(1),
            叙事功能: 叙事功能Schema,
            时间范围key: z.string().trim().min(1),
            参照事件key: z.string().trim().min(1).nullable(),
            视角主体key: z.string().trim().min(1).nullable(),
            进入方式: z.discriminatedUnion('类型', [
              z.object({ 类型: z.literal('开篇') }).strict(),
              z.object({ 类型: z.literal('承接') }).strict(),
              z.object({ 类型: z.literal('细化') }).strict(),
              z.object({ 类型: z.literal('概括') }).strict(),
              z.object({ 类型: z.literal('转场') }).strict(),
              z.object({ 类型: z.literal('回忆') }).strict(),
              z.object({ 类型: z.literal('返回'), 返回片段key: z.string().trim().min(1) }).strict(),
            ]),
            目标字数: z.tuple([z.number().int().positive(), z.number().int().positive()]),
            命题key列表: z.array(z.string().trim().min(1)).min(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

export let 叙事大纲参数Schema = z
  .object({
    叙事推进偏好: z.enum(['线性顺叙', '允许插叙回望', '多视角交织']),
    节拍切分倾向: z.enum(['紧凑大段', '自然均衡', '短段明快']),
    开场方式: z.enum(['点题先行', '指向先行', '直入进展', '提问引入']),
    评议方式: z.enum(['外部评议', '内嵌评议', '不作评议']),
  })
  .strict()

export type 叙事大纲参数 = z.infer<typeof 叙事大纲参数Schema>

/**
 * 叙事大纲节点负责将世界模型组织为宏观场景、节拍时间线与命题分配大纲。
 * 理论基础：Genette 叙事话语时间理论（顺叙、倒叙/回忆与视角）与 Labov 口头叙事结构模型。
 * 仅规划宏观骨架与每个节拍负责讲述的命题集合，不展开微观话步。
 */
export class 叙事大纲节点 extends 流水线节点<叙事大纲参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '叙事大纲',
    依据: 'Genette 叙事话语时间理论与 Labov 口头叙事结构模型',
    解决的问题: '划分宏观场景与节拍、确定主线时间与回忆配对，并将世界命题分配到各节拍',
    适用情形: '世界层已具备，需要新建或重排叙事骨架；之后须接话步规划',
    输入: { 形态: '中间表示', 槽位: ['发声者们', '世界'] },
    输出: { 形态: '中间表示', 槽位: ['叙事大纲'] },
  }
  public override readonly 最多修复次数 = 2
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(叙事大纲参数Schema, 原始参数)
    this.模型 = this.包装模型(模型)
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    return this.规划大纲(输入, [])
  }

  protected override 检查(_输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '中间表示') return ['产出形态必须为中间表示']
    return 产出.ir.叙事大纲 === undefined ? ['未生成叙事大纲'] : []
  }

  protected override async 修复(输入: 节点输入, _上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出> {
    return this.规划大纲(输入, 问题列表)
  }

  private async 规划大纲(输入: 节点输入, 修复意见: readonly string[]): Promise<节点产出> {
    let ir = this.要求中间表示(输入)
    if (ir.世界 === undefined) throw new Error('叙事大纲节点缺少世界模型')
    let 世界 = ir.世界

    let 实体表 = 建立编号表(世界.实体们, 'E')
    let 范围表 = 建立编号表(世界.时间范围们, 'T')
    let 事件表 = 建立编号表(世界.事件们, 'EV')
    let 命题表 = 建立编号表(世界.命题们, 'P')

    let 世界快照 = {
      核心话题: 世界.核心话题,
      实体列表: 世界.实体们.map((e) => ({ key: 实体表.取编号(e), ...e })),
      时间范围列表: 世界.时间范围们.map((r) => ({ key: 范围表.取编号(r), ...r })),
      事件列表: 世界.事件们.map((ev) => ({
        key: 事件表.取编号(ev),
        时间范围key: 范围表.取编号(ev.时间范围),
        谓词: ev.核心发生.谓词,
        早于事件: 世界.事件们.filter((其他) => this.事件先于(世界, ev, 其他)).map((其他) => 事件表.取编号(其他)),
      })),
      命题列表: 世界.命题们.map((p) => ({
        key: 命题表.取编号(p),
        类型: p.类型,
        语义概要: 描述命题(p),
        所属时间范围key: ((): string | null => {
          let 范围 = this.获得命题时间范围(p)
          return 范围 === null ? null : 范围表.取编号(范围)
        })(),
        关联事件key: p.类型 === '事件断言' ? 事件表.取编号(p.事件) : null,
      })),
    }

    let 提示 = [
      `任务摘要：${ir.任务摘要}`,
      `发声者列表：${JSON.stringify(ir.发声者们.map((者) => ({ 名称: 者.名称, 类别: 者.类别, 描述: 者.描述 })))}`,
      `叙事大纲参数：${JSON.stringify(this.参数)}`,
      `世界模型：${JSON.stringify(世界快照)}`,
      '请编排场景、节拍与每个节拍负责讲述的命题 key 列表：',
      '1. 同一场景的节拍必须连续排列；唯一的例外是中途回忆到别的场景，「返回」时可以接着用回忆之前的场景。只有第一个节拍可使用「开篇」。',
      '2. 节拍的「主线时间范围」与「参照事件」在承接/转场时不可倒退；「回忆」与「返回」必须栈式配对。',
      '3. 若在主线节拍的对话或叙述中只是顺带提及早先背景事件或预告将来的事，可直接把该命题放入当前主线节拍的「命题key列表」，下游话步节点会标记为局部回望或局部预告；不必为此切换主线时间。',
      '4. 全大纲必须覆盖世界模型的全部命题（每个命题至少出现在一个节拍的「命题key列表」中）。',
      ...(修复意见.length === 0 ? [] : [`上次输出存在以下问题，请修正：${修复意见.join('；')}`]),
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(大纲输出Schema))}`,
    ].join('\n')

    let 叙事大纲 = await this.模型.调用JSON(
      '叙事大纲',
      '你是叙事大纲规划器（Genette & Labov）。将世界模型编排为宏观场景、节拍时间线与命题分配大纲。',
      提示,
      大纲输出Schema.transform((数据) => this.水合大纲(世界, { 实体表, 范围表, 事件表, 命题表 }, 数据)),
    )

    return { 形态: '中间表示', ir: { ...ir, 叙事大纲 } }
  }

  private 水合大纲(
    世界: 世界模型,
    编号: {
      实体表: ReturnType<typeof 建立编号表<世界模型['实体们'][number]>>
      范围表: ReturnType<typeof 建立编号表<时间范围>>
      事件表: ReturnType<typeof 建立编号表<事件>>
      命题表: ReturnType<typeof 建立编号表<原子命题>>
    },
    数据: z.infer<typeof 大纲输出Schema>,
  ): 叙事大纲 {
    let 问题: string[] = []
    let 场景说明表 = new Map<string, string>()
    for (let 项 of 数据.场景列表) {
      if (场景说明表.has(项.key)) 问题.push(`场景 key 重复：${项.key}`)
      场景说明表.set(项.key, 项.说明)
    }

    let 已结束场景 = new Set<string>()
    let 上一场景: string | null = null
    let 节拍key集 = new Set<string>()
    let 已覆盖命题 = new Set<原子命题>()
    let 回忆返回栈: Array<{ key: string; 离开的场景: string | null }> = []
    let 时间进度栈: Array<{ 范围: Set<时间范围>; 参照: Map<时间范围, Set<事件>> }> = []
    let 已进入范围 = new Set<时间范围>()
    let 已推进参照 = new Map<时间范围, Set<事件>>()
    let 节拍列表: 叙事大纲节拍[] = []

    for (let 节拍项 of 数据.节拍列表) {
      if (节拍key集.has(节拍项.key)) {
        问题.push(`节拍 key 重复：${节拍项.key}`)
        continue
      }
      节拍key集.add(节拍项.key)

      let 场景说明 = 场景说明表.get(节拍项.场景key)
      if (场景说明 === undefined) {
        问题.push(描述无效引用(`节拍 ${节拍项.key} 的场景key`, 节拍项.场景key, '场景列表中的 key', 场景说明表.keys()))
        continue
      }
      let 离开的场景 = 上一场景
      if (节拍项.场景key !== 上一场景) {
        let 回到原场景 = 节拍项.进入方式.类型 === '返回' && 回忆返回栈.at(-1)?.离开的场景 === 节拍项.场景key
        if (已结束场景.has(节拍项.场景key) && 回到原场景 === false) {
          问题.push(
            `节拍 ${节拍项.key} 又用了已经结束的场景 ${节拍项.场景key}；同一场景的节拍须排在一起，若确实换了时间再来，请在场景列表中另建一个场景`,
          )
        }
        if (上一场景 !== null) 已结束场景.add(上一场景)
        上一场景 = 节拍项.场景key
      }
      if (节拍项.目标字数[0] > 节拍项.目标字数[1]) 问题.push(`节拍 ${节拍项.key} 目标字数区间倒置`)

      let 时间范围 = 编号.范围表.编号到节点.get(节拍项.时间范围key)
      if (时间范围 === undefined) {
        问题.push(
          描述无效引用(`节拍 ${节拍项.key} 的时间范围key`, 节拍项.时间范围key, '时间范围的 key', 编号.范围表.全部编号),
        )
        continue
      }
      let 参照事件 = 节拍项.参照事件key === null ? null : (编号.事件表.编号到节点.get(节拍项.参照事件key) ?? null)
      if (节拍项.参照事件key !== null && 参照事件 === null) {
        问题.push(
          描述无效引用(
            `节拍 ${节拍项.key} 的参照事件key`,
            节拍项.参照事件key,
            '事件的 key 或 null',
            编号.事件表.全部编号,
          ),
        )
        continue
      }
      if (参照事件 !== null && this.范围包含(世界, 时间范围, 参照事件.时间范围) === false) {
        问题.push(`节拍 ${节拍项.key} 的参照事件不属于当前时间范围`)
        continue
      }
      let 视角主体 = 节拍项.视角主体key === null ? null : (编号.实体表.编号到节点.get(节拍项.视角主体key) ?? null)

      switch (节拍项.进入方式.类型) {
        case '开篇':
          if (节拍列表.length > 0) 问题.push('只有第一个节拍能用开篇')
          break
        case '回忆':
          回忆返回栈.push({ key: 节拍项.key, 离开的场景 })
          时间进度栈.push({ 范围: 已进入范围, 参照: 已推进参照 })
          已进入范围 = new Set()
          已推进参照 = new Map()
          break
        case '返回': {
          let 待返回 = 回忆返回栈.pop()
          let 进度 = 时间进度栈.pop()
          if (待返回 === undefined || 进度 === undefined) {
            问题.push(`节拍 ${节拍项.key} 没有可返回的回忆片段`)
          } else {
            if (节拍项.进入方式.返回片段key !== 待返回.key) 问题.push(`应当返回到回忆片段 ${待返回.key}`)
            已进入范围 = 进度.范围
            已推进参照 = 进度.参照
          }
          break
        }
        case '承接':
        case '细化':
        case '概括':
        case '转场':
          break
      }

      if (节拍项.进入方式.类型 === '承接' || 节拍项.进入方式.类型 === '转场') {
        for (let 之前范围 of 已进入范围) {
          if (this.范围先于(世界, 时间范围, 之前范围)) 问题.push(`节拍 ${节拍项.key} 主线时间范围倒退，请使用回忆`)
        }
        if (参照事件 !== null) {
          for (let 事件集 of 已推进参照.values()) {
            for (let 之前事件 of 事件集) {
              if (this.事件先于(世界, 参照事件, 之前事件)) {
                问题.push(
                  `节拍 ${节拍项.key} 主线参照事件 ${编号.事件表.取编号(参照事件)} 早于之前已推进的 ${编号.事件表.取编号(之前事件)}，主线不得倒退`,
                )
              }
            }
          }
        }
      }
      已进入范围.add(时间范围)
      if (参照事件 !== null) {
        let 集 = 已推进参照.get(时间范围) ?? new Set()
        集.add(参照事件)
        已推进参照.set(时间范围, 集)
      }

      let 负责命题们: 原子命题[] = []
      let 本节已去重 = new Set<原子命题>()
      for (let key of 节拍项.命题key列表) {
        let 命题 = 编号.命题表.编号到节点.get(key)
        if (命题 === undefined) {
          问题.push(描述无效引用(`节拍 ${节拍项.key} 的命题key列表`, key, '命题的 key', 编号.命题表.全部编号))
          continue
        }
        if (本节已去重.has(命题) === false) {
          本节已去重.add(命题)
          负责命题们.push(命题)
        }
        已覆盖命题.add(命题)
      }

      节拍列表.push(
        Object.freeze({
          key: 节拍项.key,
          场景说明,
          叙事功能: 节拍项.叙事功能,
          时间范围,
          参照事件,
          视角主体,
          进入方式: this.转换进入方式(节拍项.进入方式),
          返回片段key: 节拍项.进入方式.类型 === '返回' ? 节拍项.进入方式.返回片段key : undefined,
          目标字数: Object.freeze([...节拍项.目标字数] as [number, number]),
          负责命题们: Object.freeze(负责命题们),
        }),
      )
    }

    if (回忆返回栈.length > 0) 问题.push(`回忆片段缺少返回：${回忆返回栈.map((项) => 项.key).join('、')}`)
    for (let 命题 of 世界.命题们) {
      if (已覆盖命题.has(命题) === false) 问题.push(`命题 ${编号.命题表.取编号(命题)} 未被分配到任何节拍`)
    }
    if (问题.length > 0) throw new Error(`叙事大纲校验失败：\n${问题.join('\n')}`)

    return Object.freeze({ 节拍列表: Object.freeze(节拍列表) })
  }

  private 范围包含(世界: 世界模型, 外: 时间范围, 内: 时间范围): boolean {
    return 判断范围包含(世界, 外, 内)
  }

  private 范围先于(世界: 世界模型, 先: 时间范围, 后: 时间范围): boolean {
    return 判断范围先后(世界, 先, 后)
  }

  private 事件先于(世界: 世界模型, 先: 事件, 后: 事件): boolean {
    return 判断事件先后(世界, 先, 后)
  }

  private 获得命题时间范围(命题: 原子命题): 时间范围 | null {
    switch (命题.类型) {
      case '事件断言':
        return 命题.事件.时间范围
      case '时限状态':
        return 命题.有效范围
      case '一般判断':
        return null
    }
  }

  private 转换进入方式(方式: z.infer<typeof 大纲输出Schema>['节拍列表'][number]['进入方式']): 进入方式 {
    switch (方式.类型) {
      case '开篇':
        return Object.freeze({ 类型: '开篇' })
      case '承接':
        return Object.freeze({ 类型: '承接' })
      case '细化':
        return Object.freeze({ 类型: '细化' })
      case '概括':
        return Object.freeze({ 类型: '概括' })
      case '回忆':
        return Object.freeze({ 类型: '回忆', 说明: '进入回忆' })
      case '返回':
        return Object.freeze({ 类型: '返回' })
      case '转场':
        return Object.freeze({ 类型: '转场', 说明: '切换场景或时间' })
    }
  }
}

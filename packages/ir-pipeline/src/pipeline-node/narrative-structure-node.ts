import { z } from 'zod'
import {
  获得命题语义,
  type 世界模型,
  type 事件,
  type 互动话步节点,
  type 原子命题,
  type 发声者,
  type 句子节点,
  type 场景节点,
  type 小句节点,
  type 序列节点,
  type 时体状态,
  type 时间范围,
  type 时间视角,
  type 论元实现,
  type 话语实体,
  type 话语节点,
  type 进入方式,
  type 题元角色,
} from '../model/ir/ir.js'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'
import { 建立编号表 } from '../tools/tools.js'

let 时体状态Schema = z.enum(['已然', '进行', '未然', '恒常', '习惯重复'])
let 叙事功能Schema = z.enum(['点题', '指向', '进展', '评议', '结局', '尾声'])

let 提及Schema = z
  .object({
    命题key: z.string().trim().min(1),
    叙述用途: z.enum(['首次呈现', '补充', '复提']),
    时体: 时体状态Schema.nullable(),
    呈现阶段: z.enum(['起始', '持续', '完成', '不适用']),
    时间视角: z.discriminatedUnion('类型', [
      z.object({ 类型: z.literal('主线') }).strict(),
      z
        .object({
          类型: z.literal('局部回望'),
          时间范围key: z.string().min(1),
          参照事件key: z.string().min(1).nullable(),
        })
        .strict(),
    ]),
  })
  .strict()

let 讲述输出Schema = z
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
            话语单元列表: z
              .array(
                z
                  .object({
                    发声者名称: z.string().trim().min(1),
                    听话人名称: z.string().trim().min(1).nullable(),
                    附带言语: z.string().trim().min(1).nullable(),
                    提及列表: z.array(提及Schema),
                  })
                  .strict(),
              )
              .min(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

export let 叙事结构参数Schema = z
  .object({
    叙事推进偏好: z.enum(['线性顺叙', '允许插叙回望', '多视角交织']),
    节拍切分倾向: z.enum(['紧凑大段', '自然均衡', '短段明快']),
    开场方式: z.enum(['点题先行', '指向先行', '直入进展', '提问引入']),
    评议方式: z.enum(['外部评议', '内嵌评议', '不作评议']),
  })
  .strict()

export type 叙事结构参数 = z.infer<typeof 叙事结构参数Schema>

/**
 * 叙事结构节点负责把世界模型组织成场景、节拍与互动话步构成的初始话语树。
 * 理论基础：Genette 叙事话语时间理论（顺叙、倒叙/回忆与焦点视角）与 Labov 口头叙事结构模型
 * （点题、指向、进展、评议、结局、尾声）。
 * 里面保存了叙事推进、切分与开场评议参数，以及模型调用器。
 * 可以通过它规划初始话语树，校验时间线不倒退、回忆返回匹配与命题全覆盖，并在出错时自动修复。
 */
export class 叙事结构节点 extends 流水线节点<叙事结构参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '叙事结构',
    依据: 'Genette 叙事话语时间理论（顺叙、倒叙与视角）与 Labov 口头叙事结构模型',
    解决的问题: '决定世界层的命题分几个场景、按什么时间顺序、由谁讲给谁听，形成初始话语树',
    适用情形: '所有写作流水线在世界层之后、表达层之前构建讲述骨架',
    输入: { 形态: '中间表示', 槽位: ['发声者们', '世界'] },
    输出: { 形态: '中间表示', 槽位: ['话语树'] },
  }
  public override readonly 最多修复次数 = 2
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(叙事结构参数Schema, 原始参数)
    this.模型 = 模型
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    return this.规划话语树(输入, [])
  }

  protected override 检查(_输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '中间表示') return ['产出形态必须为中间表示']
    return 产出.增量.话语树 === undefined ? ['未生成话语树'] : []
  }

  protected override async 修复(输入: 节点输入, _上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出> {
    return this.规划话语树(输入, 问题列表)
  }

  private async 规划话语树(输入: 节点输入, 修复意见: readonly string[]): Promise<节点产出> {
    let ir = this.要求中间表示(输入)
    if (ir.世界 === undefined) throw new Error('叙事结构节点缺少世界模型')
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
        合法呈现阶段: p.类型 === '事件断言' ? ['起始', '持续', '完成'] : ['不适用'],
        算子: p.算子,
        所属时间范围key: ((): string | null => {
          let 范围 = this.获得命题时间范围(p)
          return 范围 === null ? null : 范围表.取编号(范围)
        })(),
        关联事件key: ((): string | null => {
          let 事件 = this.获得命题事件(p)
          return 事件 === null ? null : 事件表.取编号(事件)
        })(),
      })),
    }

    let 提示 = [
      `任务摘要：${ir.任务摘要}`,
      `发声者列表：${JSON.stringify(ir.发声者们.map((者) => ({ 名称: 者.名称, 类别: 者.类别, 描述: 者.描述 })))}`,
      `叙事结构参数：${JSON.stringify(this.参数)}`,
      `世界模型：${JSON.stringify(世界快照)}`,
      '请编排场景、节拍与话语单元：主线时间不可倒退，回忆须配对返回，且须覆盖世界模型的全部命题。',
      ...(修复意见.length === 0 ? [] : [`上次输出存在以下问题，请修正：${修复意见.join('；')}`]),
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(讲述输出Schema))}`,
    ].join('\n')

    let 话语树 = await this.模型.调用JSON(
      '叙事结构',
      '你是叙事结构规划器（Genette & Labov）。将世界模型编排为按时间与视角组织的初始话语树。',
      提示,
      讲述输出Schema.transform((数据) => this.水合话语树(世界, ir.发声者们, { 实体表, 范围表, 事件表, 命题表 }, 数据)),
    )

    return { 形态: '中间表示', 增量: { 话语树 } }
  }

  private 水合话语树(
    世界: 世界模型,
    发声者们: readonly 发声者[],
    编号: {
      实体表: ReturnType<typeof 建立编号表<话语实体>>
      范围表: ReturnType<typeof 建立编号表<时间范围>>
      事件表: ReturnType<typeof 建立编号表<事件>>
      命题表: ReturnType<typeof 建立编号表<原子命题>>
    },
    数据: z.infer<typeof 讲述输出Schema>,
  ): 话语节点 {
    let 问题: string[] = []
    let 场景说明表 = new Map<string, string>()
    for (let 项 of 数据.场景列表) {
      if (场景说明表.has(项.key)) 问题.push(`场景 key 重复：${项.key}`)
      场景说明表.set(项.key, 项.说明)
    }

    let 已结束场景 = new Set<string>()
    let 上一场景: string | null = null
    let 节拍key集 = new Set<string>()
    let 已提及命题 = new Set<原子命题>()
    let 已提及事件 = new Set<事件>()
    let 回忆返回栈: Array<{ key: string }> = []
    let 时间进度栈: Array<{ 范围: Set<时间范围>; 参照: Map<时间范围, Set<事件>>; 事件: Map<时间范围, Set<事件>> }> = []
    let 已进入范围 = new Set<时间范围>()
    let 已推进参照 = new Map<时间范围, Set<事件>>()
    let 最近叙述事件 = new Map<时间范围, Set<事件>>()

    let 场景分组: Array<{
      场景说明: string
      时间范围: 时间范围
      参照事件: 事件 | null
      视角主体: 话语实体 | null
      节拍列表: 序列节点[]
    }> = []

    for (let 节拍项 of 数据.节拍列表) {
      if (节拍key集.has(节拍项.key)) {
        问题.push(`节拍 key 重复：${节拍项.key}`)
        continue
      }
      节拍key集.add(节拍项.key)

      if (场景说明表.has(节拍项.场景key) === false) {
        问题.push(`节拍 ${节拍项.key} 引用了不存在的场景：${节拍项.场景key}`)
        continue
      }
      if (节拍项.场景key !== 上一场景) {
        if (已结束场景.has(节拍项.场景key)) 问题.push(`场景 ${节拍项.场景key} 的节拍必须连续排列`)
        if (上一场景 !== null) 已结束场景.add(上一场景)
        上一场景 = 节拍项.场景key
      }
      if (节拍项.目标字数[0] > 节拍项.目标字数[1]) 问题.push(`节拍 ${节拍项.key} 目标字数区间倒置`)

      let 时间范围 = 编号.范围表.编号到节点.get(节拍项.时间范围key)
      if (时间范围 === undefined) {
        问题.push(`节拍 ${节拍项.key} 引用了不存在的时间范围：${节拍项.时间范围key}`)
        continue
      }
      let 参照事件 = 节拍项.参照事件key === null ? null : (编号.事件表.编号到节点.get(节拍项.参照事件key) ?? null)
      if (节拍项.参照事件key !== null && 参照事件 === null) {
        问题.push(`节拍 ${节拍项.key} 引用了不存在的参照事件：${节拍项.参照事件key}`)
        continue
      }
      if (参照事件 !== null && this.范围包含(世界, 时间范围, 参照事件.时间范围) === false) {
        问题.push(`节拍 ${节拍项.key} 的参照事件不属于当前时间范围`)
        continue
      }
      let 视角主体 = 节拍项.视角主体key === null ? null : (编号.实体表.编号到节点.get(节拍项.视角主体key) ?? null)

      switch (节拍项.进入方式.类型) {
        case '开篇':
          if (场景分组.some((组) => 组.节拍列表.length > 0)) 问题.push('只有第一个节拍能用开篇')
          break
        case '回忆':
          回忆返回栈.push({ key: 节拍项.key })
          时间进度栈.push({ 范围: 已进入范围, 参照: 已推进参照, 事件: 最近叙述事件 })
          已进入范围 = new Set()
          已推进参照 = new Map()
          最近叙述事件 = new Map()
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
            最近叙述事件 = 进度.事件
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
                  `节拍 ${节拍项.key} 主线参照事件 ${编号.事件表.取编号(参照事件)} 早于之前已推进的 ${编号.事件表.取编号(之前事件)}，主线不得倒退（请换用不早于它的事件或使用回忆）`,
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

      let 话步节点们: 互动话步节点[] = []
      for (let 单元 of 节拍项.话语单元列表) {
        let 发声者: 发声者
        try {
          发声者 = this.查找发声者(发声者们, 单元.发声者名称)
        } catch {
          问题.push(`节拍 ${节拍项.key} 引用了不存在的发声者：${单元.发声者名称}`)
          continue
        }
        let 听话人: 发声者 | null = null
        if (单元.听话人名称 !== null) {
          try {
            听话人 = this.查找发声者(发声者们, 单元.听话人名称)
          } catch {
            问题.push(`节拍 ${节拍项.key} 引用了不存在的听话人：${单元.听话人名称}`)
            continue
          }
        }
        if (听话人 === 发声者) 问题.push('听话人不能是发声者自己')
        if (单元.提及列表.length === 0 && 单元.附带言语 === null) 问题.push('话语单元至少要有一条提及或一项附带言语')

        let 句子们: 句子节点[] = []
        if (单元.附带言语 !== null) {
          句子们.push(Object.freeze({ 类型: '句子', 附带文本: 单元.附带言语, 小句列表: Object.freeze([]) }))
        }
        for (let 提及 of 单元.提及列表) {
          let 命题 = 编号.命题表.编号到节点.get(提及.命题key)
          if (命题 === undefined) {
            问题.push(`引用了不存在的命题：${提及.命题key}`)
            continue
          }
          if (命题.类型 === '事件断言' ? 提及.呈现阶段 === '不适用' : 提及.呈现阶段 !== '不适用') {
            问题.push(`命题 ${提及.命题key} 的呈现阶段与命题类型不一致`)
            continue
          }
          let 回望范围 =
            提及.时间视角.类型 === '局部回望' ? 编号.范围表.编号到节点.get(提及.时间视角.时间范围key) : undefined
          if (提及.时间视角.类型 === '局部回望' && 回望范围 === undefined) {
            问题.push(`局部回望时间范围不存在：${提及.时间视角.时间范围key}`)
            continue
          }
          let 视角: 时间视角 =
            提及.时间视角.类型 === '主线'
              ? Object.freeze({ 类型: '主线' })
              : Object.freeze({
                  类型: '局部回望',
                  时间范围: 回望范围 as 时间范围,
                  参照事件:
                    提及.时间视角.参照事件key === null
                      ? null
                      : (编号.事件表.编号到节点.get(提及.时间视角.参照事件key) ?? null),
                })

          let 被谈范围 = 视角.类型 === '主线' ? 时间范围 : 视角.时间范围
          let 被谈参照 = 视角.类型 === '主线' ? 参照事件 : 视角.参照事件
          let 命题事件 = this.获得命题事件(命题)
          let 命题范围 = this.获得命题时间范围(命题)
          if (命题.类型 === '事件断言' && 命题范围 !== null && this.范围包含(世界, 被谈范围, 命题范围) === false) {
            问题.push(`命题 ${提及.命题key} 不属于被谈时间范围`)
          }
          if (命题.类型 === '时限状态' && this.范围包含(世界, 命题.有效范围, 被谈范围) === false) {
            问题.push(`状态命题 ${提及.命题key} 的有效范围未覆盖被谈时间范围`)
          }
          if (命题事件 !== null && 被谈参照 === null) {
            问题.push(`描述具体事件 ${提及.命题key} 时片段须提供参照事件`)
          }

          switch (提及.叙述用途) {
            case '首次呈现':
              if (已提及命题.has(命题)) 问题.push(`命题 ${提及.命题key} 被重复首次呈现`)
              break
            case '补充':
            case '复提':
              if (已提及命题.has(命题) === false && (命题事件 === null || 已提及事件.has(命题事件) === false)) {
                问题.push(`提及 ${提及.命题key} 补充或复提了尚未呈现的命题或事件`)
              }
              break
          }

          let 时体: 时体状态 = 提及.时体 ?? (视角.类型 === '局部回望' && 命题.类型 === '事件断言' ? '已然' : '已然')
          if (命题事件 !== null && 视角.类型 === '主线') {
            let 最近 = 最近叙述事件.get(时间范围) ?? new Set()
            for (let 之前 of 最近) {
              if (this.事件先于(世界, 命题事件, 之前)) 问题.push(`主线提及 ${提及.命题key} 倒退到早先事件`)
            }
            最近.add(命题事件)
            最近叙述事件.set(时间范围, 最近)
          }
          if (命题事件 !== null) 已提及事件.add(命题事件)
          已提及命题.add(命题)

          let 小句 = this.构造初始小句(命题, 提及.叙述用途, 时体, 提及.呈现阶段, 视角)
          句子们.push(Object.freeze({ 类型: '句子', 小句列表: Object.freeze([小句]) }))
        }

        let 话步内容: 话语节点 =
          句子们.length === 1 && 句子们[0] !== undefined
            ? 句子们[0]
            : Object.freeze({ 类型: '序列', 子节点: Object.freeze(句子们) })
        话步节点们.push(Object.freeze({ 类型: '互动话步', 发声者, 听话人, 内容: 话步内容 }))
      }

      let 节拍节点: 序列节点 = Object.freeze({
        类型: '序列',
        叙事功能: 节拍项.叙事功能,
        进入方式: this.转换进入方式(节拍项.进入方式),
        目标字数: Object.freeze([...节拍项.目标字数] as [number, number]),
        子节点: Object.freeze(话步节点们),
      })

      let 场景说明 = 场景说明表.get(节拍项.场景key) ?? 节拍项.场景key
      let 上一组 = 场景分组.at(-1)
      if (上一组 !== undefined && 上一组.场景说明 === 场景说明) 上一组.节拍列表.push(节拍节点)
      else 场景分组.push({ 场景说明, 时间范围, 参照事件, 视角主体, 节拍列表: [节拍节点] })
    }

    if (回忆返回栈.length > 0) 问题.push(`回忆片段缺少返回：${回忆返回栈.map((项) => 项.key).join('、')}`)
    for (let 命题 of 世界.命题们) {
      if (已提及命题.has(命题) === false) 问题.push(`命题 ${编号.命题表.取编号(命题)} 未被安排讲述`)
    }
    if (问题.length > 0) throw new Error(`叙事结构校验失败：\n${问题.join('\n')}`)

    let 场景节点们: 场景节点[] = 场景分组.map((组) =>
      Object.freeze({
        类型: '场景',
        说明: 组.场景说明,
        时间范围: 组.时间范围,
        参照事件: 组.参照事件,
        视角主体: 组.视角主体,
        内容: Object.freeze({ 类型: '序列', 子节点: Object.freeze(组.节拍列表) }),
      }),
    )
    return 场景节点们.length === 1 && 场景节点们[0] !== undefined
      ? 场景节点们[0]
      : Object.freeze({ 类型: '序列', 子节点: Object.freeze(场景节点们) })
  }

  private 范围包含(世界: 世界模型, 外: 时间范围, 内: 时间范围): boolean {
    return 外 === 内 || 世界.范围包含传递.get(外)?.has(内) === true
  }

  private 范围先于(世界: 世界模型, 先: 时间范围, 后: 时间范围): boolean {
    return 世界.范围先后传递.get(先)?.has(后) === true
  }

  private 事件先于(世界: 世界模型, 先: 事件, 后: 事件): boolean {
    return 世界.事件先后传递.get(先)?.has(后) === true
  }

  private 获得命题事件(命题: 原子命题): 事件 | null {
    return 命题.类型 === '事件断言' ? 命题.事件 : null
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

  private 转换进入方式(方式: z.infer<typeof 讲述输出Schema>['节拍列表'][number]['进入方式']): 进入方式 {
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

  private 构造初始小句(
    命题: 原子命题,
    叙述用途: '首次呈现' | '补充' | '复提',
    时体: 时体状态,
    呈现阶段: '起始' | '持续' | '完成' | '不适用',
    时间视角: 时间视角,
  ): 小句节点 {
    let 语义 = 获得命题语义(命题)
    let 论元实现表: Partial<Record<题元角色, 论元实现>> = {}
    for (let [角色, 实体] of Object.entries(语义.论元表) as Array<[题元角色, 话语实体]>) {
      论元实现表[角色] = Object.freeze({ 实体, 指称方式: '全名', 目标词: null, 评价: null })
    }
    return Object.freeze({
      命题,
      叙述用途,
      时体,
      呈现阶段,
      时间视角,
      谓词实现: Object.freeze({ 目标词: null, 评价: null }),
      论元实现表: Object.freeze(论元实现表),
    })
  }
}

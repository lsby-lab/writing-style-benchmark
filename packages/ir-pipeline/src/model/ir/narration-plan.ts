import type { 内容模型 } from './content-model.js'
import { 话语计划, type 命题提及, type 时间参照, type 话语片段 } from './discourse-plan.js'
import { 讲述计划传输Schema, type 叙事功能, type 讲述计划传输数据 } from './narration-schema.js'
import { 规划错误, type 规划问题 } from './plan-errors.js'
import type { 发声者, 发声者表 } from './speaker.js'

export type 场景 = Readonly<{ key: string; 说明: string }>

export type 话语单元 = Readonly<{
  key: string
  发声者: 发声者
  听话人: 发声者 | null
  附带言语: string | null
  提及列表: readonly 命题提及[]
}>

export type 节拍 = Readonly<{
  key: string
  场景: 场景
  叙事功能: 叙事功能
  片段: 话语片段
  单元列表: readonly 话语单元[]
}>

/**
 * 讲述计划描述文本由谁、对谁、按什么顺序讲出来。
 * 节拍在时间参照上沿用话语计划的全部约束；每个节拍再分成若干话语单元，单元记录发声者、听话人与所说的命题。
 */
export class 讲述计划 {
  private readonly 内容: 内容模型
  private readonly 话语: 话语计划
  private readonly 数据: 讲述计划传输数据
  private readonly 场景们: readonly 场景[]
  private readonly 节拍们: readonly 节拍[]
  private readonly 单元表 = new Map<string, 话语单元>()
  private readonly 提及所属单元 = new Map<命题提及, 话语单元>()
  private readonly 提及所属节拍 = new Map<命题提及, 节拍>()

  public constructor(内容: 内容模型, 发声者: 发声者表, 输入: 讲述计划传输数据) {
    this.内容 = 内容
    this.数据 = 讲述计划传输Schema.parse(输入)
    let 问题: 规划问题[] = []

    let 场景表 = new Map<string, 场景>()
    for (let 项 of this.数据.场景列表) {
      if (场景表.has(项.key)) 问题.push({ 位置: `场景 ${项.key}`, 原因: '场景 key 重复' })
      场景表.set(项.key, Object.freeze({ ...项 }))
    }
    let 已结束场景 = new Set<string>()
    let 上一场景: string | null = null
    let 单元key集合 = new Set<string>()
    for (let 节拍项 of this.数据.节拍列表) {
      if (场景表.has(节拍项.场景key) === false)
        问题.push({ 位置: `节拍 ${节拍项.key}`, 原因: `引用不存在的场景：${节拍项.场景key}` })
      if (节拍项.场景key !== 上一场景) {
        if (已结束场景.has(节拍项.场景key))
          问题.push({ 位置: `节拍 ${节拍项.key}`, 原因: `场景 ${节拍项.场景key} 的节拍必须连续排列` })
        if (上一场景 !== null) 已结束场景.add(上一场景)
        上一场景 = 节拍项.场景key
      }
      for (let 单元 of 节拍项.话语单元列表) {
        let 位置 = `节拍 ${节拍项.key}/话语单元 ${单元.key}`
        if (单元key集合.has(单元.key)) 问题.push({ 位置, 原因: '话语单元 key 重复' })
        单元key集合.add(单元.key)
        if (发声者.包含(单元.发声者key) === false) {
          问题.push({
            位置,
            原因: `发声者不存在：${单元.发声者key}；可用：${发声者
              .获得列表()
              .map((值) => 值.key)
              .join('、')}`,
          })
          continue
        }
        if (单元.听话人key !== null && 发声者.包含(单元.听话人key) === false)
          问题.push({
            位置,
            原因: `听话人不存在：${单元.听话人key}；发声者列表是固定的，听话人只能是 ${发声者
              .获得列表()
              .map((值) => 值.key)
              .join('、')} 之一，说给读者或观众时填 null`,
          })
        if (单元.听话人key === 单元.发声者key) 问题.push({ 位置, 原因: '听话人不能是发声者自己' })
        if (单元.提及列表.length === 0 && 单元.附带言语 === null)
          问题.push({ 位置, 原因: '话语单元至少要有一条提及或一项附带言语' })
        if (发声者.获得(单元.发声者key).类别 === '舞台说明' && (单元.附带言语 !== null || 单元.听话人key !== null))
          问题.push({ 位置, 原因: '舞台说明只交代命题，听话人与附带言语都填 null' })
      }
    }
    if (问题.length > 0) throw new 规划错误(问题)

    this.话语 = new 话语计划(内容, {
      片段列表: this.数据.节拍列表.map(({ 场景key: _场景, 叙事功能: _功能, 话语单元列表, ...片段 }) => ({
        ...片段,
        提及列表: 话语单元列表.flatMap((单元) => 单元.提及列表),
      })),
      关系列表: this.数据.节拍关系列表.map((边) => ({
        源片段key: 边.源节拍key,
        目标片段key: 边.目标节拍key,
        关系: 边.关系,
      })),
    })

    this.场景们 = Object.freeze([...场景表.values()])
    this.节拍们 = Object.freeze(
      this.数据.节拍列表.map((节拍项, 序号): 节拍 => {
        let 片段 = this.话语.获得片段列表()[序号]
        let 场景值 = 场景表.get(节拍项.场景key)
        if (片段 === undefined || 片段.key !== 节拍项.key || 场景值 === undefined)
          throw new Error(`节拍 ${节拍项.key} 与话语片段不一致`)
        let 单元列表 = 节拍项.话语单元列表.map(
          (单元项): 话语单元 =>
            Object.freeze({
              key: 单元项.key,
              发声者: 发声者.获得(单元项.发声者key),
              听话人: 单元项.听话人key === null ? null : 发声者.获得(单元项.听话人key),
              附带言语: 单元项.附带言语,
              提及列表: Object.freeze(单元项.提及列表.map((提及项) => this.话语.获得提及(提及项.key))),
            }),
        )
        let 值: 节拍 = Object.freeze({
          key: 节拍项.key,
          场景: 场景值,
          叙事功能: 节拍项.叙事功能,
          片段,
          单元列表: Object.freeze(单元列表),
        })
        for (let 单元 of 单元列表) {
          this.单元表.set(单元.key, 单元)
          for (let 提及 of 单元.提及列表) {
            this.提及所属单元.set(提及, 单元)
            this.提及所属节拍.set(提及, 值)
          }
        }
        return 值
      }),
    )
  }

  public 属于内容(内容: 内容模型): boolean {
    return this.内容 === 内容
  }

  public 获得话语(): 话语计划 {
    return this.话语
  }

  public 获得场景列表(): readonly 场景[] {
    return this.场景们
  }

  public 获得节拍列表(): readonly 节拍[] {
    return this.节拍们
  }

  public 获得单元列表(): readonly 话语单元[] {
    return Object.freeze([...this.单元表.values()])
  }

  public 获得单元(key: string): 话语单元 {
    let 值 = this.单元表.get(key)
    if (值 === undefined) throw new Error(`不存在的话语单元：${key}`)
    return 值
  }

  public 获得提及列表(): readonly 命题提及[] {
    return this.话语.获得提及列表()
  }

  public 获得提及(key: string): 命题提及 {
    return this.话语.获得提及(key)
  }

  public 获得提及所属单元(提及: 命题提及): 话语单元 {
    let 值 = this.提及所属单元.get(提及)
    if (值 === undefined) throw new Error(`提及 ${提及.key} 不属于当前讲述计划`)
    return 值
  }

  public 获得提及所属节拍(提及: 命题提及): 节拍 {
    let 值 = this.提及所属节拍.get(提及)
    if (值 === undefined) throw new Error(`提及 ${提及.key} 不属于当前讲述计划`)
    return 值
  }

  public 获得提及时间参照(提及: 命题提及): 时间参照 {
    return this.话语.获得提及时间参照(提及)
  }

  public 获得发声者单元列表(发声者key: string): readonly 话语单元[] {
    return Object.freeze(this.获得单元列表().filter((单元) => 单元.发声者.key === 发声者key))
  }

  public 获得发声者提及列表(发声者key: string): readonly 命题提及[] {
    return Object.freeze(this.获得发声者单元列表(发声者key).flatMap((单元) => 单元.提及列表))
  }

  /** 导出时把由先后推出的时体填回。 */
  public 导出快照(): 讲述计划传输数据 {
    let 快照 = structuredClone(this.数据)
    for (let 节拍项 of 快照.节拍列表)
      for (let 单元 of 节拍项.话语单元列表)
        for (let 提及 of 单元.提及列表) 提及.时体 = this.话语.获得提及(提及.key).时体
    return 快照
  }
}

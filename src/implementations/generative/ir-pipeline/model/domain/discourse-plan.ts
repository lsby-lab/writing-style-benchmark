import { 话语计划传输Schema, type 时体状态, type 话语计划传输数据 } from '../planning/discourse-schema.js'
import { 内容模型, type 事件, type 原子命题, type 时间范围, type 话语实体 } from './content-model.js'

export type 命题提及 = Readonly<{ key: string; 命题: 原子命题; 叙述用途: '首次呈现' | '补充' | '回顾'; 时体: 时体状态 }>

export type 话语片段 = Readonly<{
  key: string
  时间范围: 时间范围
  参照事件: 事件 | null
  视角主体: 话语实体
  进入方式: Readonly<话语计划传输数据['片段列表'][number]['进入方式']>
  目标字数: readonly [number, number]
  提及列表: readonly 命题提及[]
}>

/**
 * 话语计划组织作品的讲述顺序，将内容命题放入有时间参照的片段。
 * 它维护回忆与返回范围、提及身份和时序约束，并提供有序的片段与提及供表达流水线使用。
 */
export class 话语计划 {
  private readonly 内容: 内容模型
  private readonly 片段们: readonly 话语片段[]
  private readonly 提及表 = new Map<string, 命题提及>()
  private readonly 所属片段 = new Map<命题提及, 话语片段>()
  private readonly 数据: 话语计划传输数据

  public constructor(内容: 内容模型, 输入: 话语计划传输数据) {
    this.内容 = 内容
    this.数据 = 话语计划传输Schema.parse(输入)
    let 片段表 = new Map<string, 话语片段>()
    let 已提及命题 = new Set<原子命题>()
    let 已提及事件 = new Set<事件>()
    let 最近叙述事件 = new Map<时间范围, Set<事件>>()
    let 回忆返回栈: 话语片段[] = []
    let 已推进参照 = new Map<时间范围, Set<事件>>()
    let 时间进度栈: Array<{ 参照: Map<时间范围, Set<事件>>; 事件: Map<时间范围, Set<事件>> }> = []
    let 片段们: 话语片段[] = []
    for (let 项 of this.数据.片段列表) {
      if (片段表.has(项.key)) throw new Error(`重复的话语片段 key：${项.key}`)
      if (项.目标字数[0] > 项.目标字数[1]) throw new Error(`片段 ${项.key} 字数区间倒置`)
      let 时间范围 = 内容.获得时间范围(项.时间范围key)
      let 参照事件 = 项.参照事件key === null ? null : 内容.获得事件(项.参照事件key)
      if (参照事件 !== null && 参照事件.时间范围 !== 时间范围)
        throw new Error(`片段 ${项.key} 参照事件不属于当前时间范围`)
      let 视角主体 = 内容.获得实体(项.视角主体key)
      let 片段框架 = { key: 项.key, 时间范围, 参照事件, 视角主体, 进入方式: 项.进入方式 }
      this.校验片段进入(片段框架, 片段们.at(-1), 回忆返回栈)
      switch (项.进入方式.类型) {
        case '回忆':
          时间进度栈.push({ 参照: 已推进参照, 事件: 最近叙述事件 })
          已推进参照 = new Map()
          最近叙述事件 = new Map()
          break
        case '返回': {
          let 进度 = 时间进度栈.pop()
          if (进度 === undefined) throw new Error('返回时缺少原时间进度')
          已推进参照 = 进度.参照
          最近叙述事件 = 进度.事件
          break
        }
        case '开篇':
        case '承接':
        case '转场':
          break
      }
      let 之前参照 = 已推进参照.get(时间范围) ?? new Set<事件>()
      if (参照事件 !== null) {
        if ([...之前参照].some((之前) => 内容.事件先于(参照事件, 之前))) {
          throw new Error(`片段 ${项.key} 的时间参照早于该范围已推进的位置`)
        }
        之前参照.add(参照事件)
        已推进参照.set(时间范围, 之前参照)
      }
      let 提及列表 = 项.提及列表.map((提及项): 命题提及 => {
        if (this.提及表.has(提及项.key)) throw new Error(`重复的提及 key：${提及项.key}`)
        let 命题 = 内容.获得命题(提及项.命题key)
        if (命题.时间范围 !== 时间范围) throw new Error(`提及 ${提及项.key} 的命题不属于片段时间范围`)
        if (命题.事件 !== null && 参照事件 === null)
          throw new Error(`提及 ${提及项.key} 描述具体事件，片段须提供参照事件`)
        switch (提及项.叙述用途) {
          case '首次呈现':
            if (已提及命题.has(命题)) throw new Error(`命题 ${命题.key} 被重复首次呈现`)
            break
          case '补充':
          case '回顾':
            if (已提及命题.has(命题) === false && (命题.事件 === null || 已提及事件.has(命题.事件) === false)) {
              throw new Error(`提及 ${提及项.key} 补充或回顾了尚未呈现的命题或事件`)
            }
            break
        }
        this.校验提及时体(命题, 参照事件, 提及项.时体)
        if (命题.事件 !== null) {
          let 最近事件 = 最近叙述事件.get(时间范围) ?? new Set<事件>()
          if (
            [...最近事件].some((之前) => 命题.事件 !== null && 内容.事件先于(命题.事件, 之前)) &&
            提及项.叙述用途 !== '回顾'
          ) {
            throw new Error(`提及 ${提及项.key} 倒退到早先事件，须明确安排为回顾`)
          }
          if (提及项.叙述用途 === '回顾' && 提及项.时体 !== '已然') {
            throw new Error(`回顾提及 ${提及项.key} 须使用已然时体`)
          }
          if (提及项.叙述用途 !== '回顾') {
            最近事件.add(命题.事件)
            最近叙述事件.set(时间范围, 最近事件)
          }
          已提及事件.add(命题.事件)
        }
        let 提及 = Object.freeze({ key: 提及项.key, 命题, 叙述用途: 提及项.叙述用途, 时体: 提及项.时体 })
        this.提及表.set(提及.key, 提及)
        已提及命题.add(命题)
        return 提及
      })
      let 目标字数: [number, number] = [...项.目标字数]
      let 片段: 话语片段 = Object.freeze({
        key: 项.key,
        时间范围,
        参照事件,
        视角主体,
        进入方式: Object.freeze({ ...项.进入方式 }),
        目标字数: Object.freeze(目标字数),
        提及列表: Object.freeze(提及列表),
      })
      for (let 提及 of 提及列表) this.所属片段.set(提及, 片段)
      片段表.set(片段.key, 片段)
      片段们.push(片段)
    }
    if (回忆返回栈.length > 0) throw new Error('话语计划的回忆片段缺少返回')
    for (let 命题 of 内容.获得命题列表()) {
      if (已提及命题.has(命题) === false) throw new Error(`命题 ${命题.key} 没有安排提及`)
    }
    for (let 边 of this.数据.关系列表) {
      if (
        边.源片段key === 边.目标片段key ||
        片段表.has(边.源片段key) === false ||
        片段表.has(边.目标片段key) === false
      ) {
        throw new Error(`话语关系引用无效：${边.源片段key} -> ${边.目标片段key}`)
      }
    }
    this.片段们 = Object.freeze(片段们)
  }

  public 获得片段列表(): readonly 话语片段[] {
    return this.片段们
  }
  public 属于内容(内容: 内容模型): boolean {
    return this.内容 === 内容
  }
  public 获得提及列表(): readonly 命题提及[] {
    return Object.freeze([...this.提及表.values()])
  }
  public 获得提及(key: string): 命题提及 {
    let 提及 = this.提及表.get(key)
    if (提及 === undefined) throw new Error(`不存在的提及：${key}`)
    return 提及
  }
  public 获得所属片段(提及: 命题提及): 话语片段 {
    let 片段 = this.所属片段.get(提及)
    if (片段 === undefined) throw new Error(`提及 ${提及.key} 不属于当前话语计划`)
    return 片段
  }
  public 导出快照(): 话语计划传输数据 {
    return structuredClone(this.数据)
  }

  private 校验提及时体(命题: 原子命题, 参照: 事件 | null, 时体: 时体状态): void {
    if (命题.事件 === null || 参照 === null) return
    if (this.内容.事件先于(命题.事件, 参照) && 时体 !== '已然') {
      throw new Error(`命题 ${命题.key} 的事件早于参照事件，须呈现为已然`)
    }
    if (this.内容.事件先于(参照, 命题.事件) && 时体 !== '未然') {
      throw new Error(`命题 ${命题.key} 的事件晚于参照事件，须呈现为未然`)
    }
  }

  private 校验片段进入(
    片段: Pick<话语片段, 'key' | '时间范围' | '参照事件' | '进入方式'>,
    前片段: 话语片段 | undefined,
    返回栈: 话语片段[],
  ): void {
    if (前片段 === undefined) {
      if (片段.进入方式.类型 !== '开篇') throw new Error('首片段必须为开篇')
      return
    }
    switch (片段.进入方式.类型) {
      case '开篇':
        throw new Error('只有首片段可以为开篇')
      case '承接':
        if (片段.时间范围 !== 前片段.时间范围) throw new Error('承接片段必须保持时间范围')
        this.校验参照推进(前片段, 片段)
        break
      case '转场':
        if (this.内容.范围先于(片段.时间范围, 前片段.时间范围)) throw new Error('切入更早时间范围须声明回忆')
        break
      case '回忆':
        if (this.内容.范围先于(片段.时间范围, 前片段.时间范围) === false)
          throw new Error('回忆时间范围须明确早于原片段')
        返回栈.push(前片段)
        break
      case '返回': {
        let 目标 = 返回栈.pop()
        if (目标 === undefined || 片段.进入方式.返回片段key !== 目标.key || 片段.时间范围 !== 目标.时间范围) {
          throw new Error('返回片段必须回到最近一次进入回忆前的片段时间范围')
        }
        this.校验参照推进(目标, 片段)
        break
      }
    }
  }

  private 校验参照推进(之前: 话语片段, 之后: Pick<话语片段, 'key' | '参照事件'>): void {
    if (之前.参照事件 !== null && 之后.参照事件 !== null && this.内容.事件先于(之后.参照事件, 之前.参照事件)) {
      throw new Error(`片段 ${之后.key} 的叙述参照倒退，应将早先事件安排为回顾提及`)
    }
  }
}

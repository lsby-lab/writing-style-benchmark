import { 内容传输Schema, type 内容传输数据, type 命题算子, type 题元角色 } from '../planning/content-schema.js'

export type { 命题算子, 时体状态, 题元角色 } from '../planning/content-schema.js'
export type 话语实体 = Readonly<{ key: string; 概念原型: string; 实体类别: '人称' | '事物' | '抽象概念' | '事件' }>
export type 时间范围 = Readonly<{ key: string; 说明: string }>
export type 事件 = Readonly<{ key: string; 说明: string; 时间范围: 时间范围 }>
export type 原子命题 = Readonly<{
  key: string
  谓词: string
  论元表: Readonly<Partial<Record<题元角色, 话语实体>>>
  算子: readonly 命题算子[]
  事件: 事件 | null
  时间范围: 时间范围
}>
export type 内容关系 = Readonly<{ 源命题: 原子命题; 目标命题: 原子命题; 关系: '因果' | '条件'; 反事实: boolean }>

/**
 * 内容模型描述一篇作品中的实体、事件、命题及其时间约束。
 * 它维护事件身份与引用的一致性，允许查询已知先后关系并导出独立的内容记录。
 */
export class 内容模型 {
  private readonly 数据: 内容传输数据
  private readonly 实体表 = new Map<string, 话语实体>()
  private readonly 范围表 = new Map<string, 时间范围>()
  private readonly 事件表 = new Map<string, 事件>()
  private readonly 命题表 = new Map<string, 原子命题>()
  private readonly 范围可达 = new Map<string, Set<string>>()
  private readonly 事件可达 = new Map<string, Set<string>>()

  public constructor(输入: 内容传输数据) {
    this.数据 = 内容传输Schema.parse(输入)
    for (let 项 of this.数据.实体列表) {
      if (this.实体表.has(项.key)) throw new Error(`重复实体：${项.key}`)
      this.实体表.set(项.key, Object.freeze({ ...项 }))
    }
    for (let 项 of this.数据.时间范围列表) {
      if (this.范围表.has(项.key)) throw new Error(`重复时间范围：${项.key}`)
      this.范围表.set(项.key, Object.freeze({ ...项 }))
    }
    for (let 项 of this.数据.事件列表) {
      if (this.事件表.has(项.key)) throw new Error(`重复事件：${项.key}`)
      this.事件表.set(
        项.key,
        Object.freeze({ key: 项.key, 说明: 项.说明, 时间范围: this.获得时间范围(项.时间范围key) }),
      )
    }
    for (let 项 of this.数据.命题列表) {
      if (this.命题表.has(项.key)) throw new Error(`重复命题：${项.key}`)
      let 论元表: Partial<Record<题元角色, 话语实体>> = {}
      for (let 论元 of 项.论元) {
        if (论元表[论元.角色] !== undefined) throw new Error(`命题 ${项.key} 重复题元：${论元.角色}`)
        let 实体 = this.实体表.get(论元.实体key)
        if (实体 === undefined) throw new Error(`不存在的实体：${论元.实体key}`)
        论元表[论元.角色] = 实体
      }
      let 时间范围 = this.获得时间范围(项.时间范围key)
      let 事件 = 项.事件key === null ? null : this.获得事件(项.事件key)
      if (事件 !== null && 事件.时间范围 !== 时间范围) throw new Error(`命题 ${项.key} 与事件的时间范围冲突`)
      this.命题表.set(
        项.key,
        Object.freeze({
          key: 项.key,
          谓词: 项.谓词,
          论元表: Object.freeze(论元表),
          算子: Object.freeze([...项.算子]),
          事件,
          时间范围,
        }),
      )
    }
    this.构建先后(this.范围表, this.数据.范围先后, this.范围可达)
    let 事件边 = [...this.数据.事件先后]
    for (let 先 of this.事件表.values()) {
      for (let 后 of this.事件表.values()) {
        if (this.范围先于(先.时间范围, 后.时间范围)) 事件边.push({ 先key: 先.key, 后key: 后.key })
      }
    }
    this.构建先后(this.事件表, 事件边, this.事件可达)
    for (let 关系 of this.数据.内容关系列表) {
      this.获得命题(关系.源key)
      this.获得命题(关系.目标key)
      if (关系.源key === 关系.目标key) throw new Error('内容关系不能连接同一命题')
      if (关系.反事实 && 关系.关系 !== '条件') throw new Error('反事实仅适用于条件关系')
    }
  }

  public 获得核心话题(): string {
    return this.数据.核心话题
  }

  public 获得命题列表(): readonly 原子命题[] {
    return Object.freeze([...this.命题表.values()])
  }
  public 获得事件列表(): readonly 事件[] {
    return Object.freeze([...this.事件表.values()])
  }
  public 获得时间范围列表(): readonly 时间范围[] {
    return Object.freeze([...this.范围表.values()])
  }
  public 获得实体(key: string): 话语实体 {
    let 值 = this.实体表.get(key)
    if (值 === undefined) throw new Error(`不存在的实体：${key}`)
    return 值
  }
  public 获得命题(key: string): 原子命题 {
    let 值 = this.命题表.get(key)
    if (值 === undefined) throw new Error(`不存在的命题：${key}`)
    return 值
  }
  public 获得事件(key: string): 事件 {
    let 值 = this.事件表.get(key)
    if (值 === undefined) throw new Error(`不存在的事件：${key}`)
    return 值
  }
  public 获得时间范围(key: string): 时间范围 {
    let 值 = this.范围表.get(key)
    if (值 === undefined) throw new Error(`不存在的时间范围：${key}`)
    return 值
  }
  public 事件先于(先: 事件, 后: 事件): boolean {
    if (this.获得事件(先.key) !== 先 || this.获得事件(后.key) !== 后) throw new Error('事件不属于当前内容模型')
    return this.事件可达.get(先.key)?.has(后.key) === true
  }
  public 范围先于(先: 时间范围, 后: 时间范围): boolean {
    if (this.获得时间范围(先.key) !== 先 || this.获得时间范围(后.key) !== 后)
      throw new Error('时间范围不属于当前内容模型')
    return this.范围可达.get(先.key)?.has(后.key) === true
  }
  public 获得内容关系(): readonly 内容关系[] {
    return Object.freeze(
      this.数据.内容关系列表.map((项) =>
        Object.freeze({
          源命题: this.获得命题(项.源key),
          目标命题: this.获得命题(项.目标key),
          关系: 项.关系,
          反事实: 项.反事实,
        }),
      ),
    )
  }
  public 导出快照(): 内容传输数据 {
    return structuredClone(this.数据)
  }

  private 构建先后<T>(
    表: ReadonlyMap<string, T>,
    边: readonly { 先key: string; 后key: string }[],
    输出: Map<string, Set<string>>,
  ): void {
    for (let key of 表.keys()) 输出.set(key, new Set())
    for (let 项 of 边) {
      let 后续 = 输出.get(项.先key)
      if (后续 === undefined || 表.has(项.后key) === false)
        throw new Error(`先后关系引用不存在：${项.先key} -> ${项.后key}`)
      后续.add(项.后key)
    }
    for (let 中间 of 表.keys()) {
      for (let 先 of 表.keys()) {
        let 后续 = 输出.get(先)
        if (后续?.has(中间) === true) {
          for (let 后 of 输出.get(中间) ?? []) 后续.add(后)
        }
      }
    }
    for (let [key, 后续] of 输出) {
      if (后续.has(key)) throw new Error(`时间先后存在环：${key}`)
    }
  }
}

import { 内容传输Schema, type 内容传输数据, type 命题算子, type 题元角色 } from './content-schema.js'
import { 规划错误, type 规划问题 } from './plan-errors.js'

export type { 命题算子, 时体状态, 题元角色 } from './content-schema.js'
export type 话语实体 = Readonly<{ key: string; 概念原型: string; 实体类别: '人称' | '事物' | '抽象概念' | '事件' }>
export type 时间范围 = Readonly<{ key: string; 说明: string }>
export type 命题语义 = Readonly<{ 谓词: string; 论元表: Readonly<Partial<Record<题元角色, 话语实体>>> }>
export type 事件 = Readonly<{ key: string; 核心发生: 命题语义; 时间范围: 时间范围 }>
export type 原子命题 = Readonly<{ key: string; 算子: readonly 命题算子[] }> &
  (
    | Readonly<{ 类型: '事件断言'; 事件: 事件 }>
    | Readonly<{ 类型: '时限状态'; 语义: 命题语义; 有效范围: 时间范围 }>
    | Readonly<{ 类型: '一般判断'; 语义: 命题语义 }>
  )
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
  private readonly 包含可达 = new Map<string, Set<string>>()
  private readonly 事件可达 = new Map<string, Set<string>>()

  public constructor(输入: 内容传输数据) {
    this.数据 = 内容传输Schema.parse(输入)
    this.检查引用()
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
        Object.freeze({
          key: 项.key,
          核心发生: this.水合语义(项.核心发生),
          时间范围: this.获得时间范围(项.时间范围key),
        }),
      )
    }
    for (let 项 of this.数据.命题列表) {
      if (this.命题表.has(项.key)) throw new Error(`重复命题：${项.key}`)
      let 共用 = { key: 项.key, 算子: Object.freeze([...项.算子]) }
      switch (项.类型) {
        case '事件断言':
          this.命题表.set(项.key, Object.freeze({ ...共用, 类型: 项.类型, 事件: this.获得事件(项.事件key) }))
          break
        case '时限状态':
          this.命题表.set(
            项.key,
            Object.freeze({
              ...共用,
              类型: 项.类型,
              语义: this.水合语义(项.语义),
              有效范围: this.获得时间范围(项.有效范围key),
            }),
          )
          break
        case '一般判断':
          this.命题表.set(项.key, Object.freeze({ ...共用, 类型: 项.类型, 语义: this.水合语义(项.语义) }))
          break
      }
    }
    this.构建先后(
      this.范围表,
      this.数据.范围包含.map((边) => ({ 先key: 边.外key, 后key: 边.内key })),
      this.包含可达,
    )
    this.构建先后(this.范围表, this.数据.范围先后, this.范围可达)
    for (let 外 of this.范围表.values())
      for (let 内 of this.范围表.values()) {
        if (this.范围包含(外, 内) && (this.范围先于(外, 内) || this.范围先于(内, 外)))
          throw new Error('范围包含与先后冲突')
      }
    let 变化 = true
    while (变化) {
      变化 = false
      let 下推边: Array<{ 先key: string; 后key: string }> = []
      for (let 先 of this.范围表.values())
        for (let 后 of this.范围表.values()) {
          if (this.范围先于(先, 后)) {
            下推边.push({ 先key: 先.key, 后key: 后.key })
            if (this.范围可达.get(先.key)?.has(后.key) !== true) 变化 = true
          }
        }
      if (变化) this.构建先后(this.范围表, 下推边, this.范围可达)
    }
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

  public 获得实体列表(): readonly 话语实体[] {
    return Object.freeze([...this.实体表.values()])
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
  public 获得范围内事件(范围: 时间范围): readonly 事件[] {
    if (this.获得时间范围(范围.key) !== 范围) throw new Error('时间范围不属于当前内容模型')
    return Object.freeze(this.获得事件列表().filter((事件) => this.范围包含(范围, 事件.时间范围)))
  }
  public 获得实体(key: string): 话语实体 {
    let 值 = this.实体表.get(key)
    if (值 === undefined) throw new Error(`不存在的实体：${key}`)
    return 值
  }
  public 查找实体(key: string): 话语实体 | null {
    return this.实体表.get(key) ?? null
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
    for (let 外先 of this.范围表.values())
      for (let 外后 of this.范围表.values()) {
        if (this.范围包含(外先, 先) && this.范围包含(外后, 后) && this.范围可达.get(外先.key)?.has(外后.key) === true)
          return true
      }
    return false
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

  public 获得命题语义(命题: 原子命题): 命题语义 {
    this.校验命题归属(命题)
    switch (命题.类型) {
      case '事件断言':
        return 命题.事件.核心发生
      case '时限状态':
      case '一般判断':
        return 命题.语义
    }
  }
  public 获得命题事件(命题: 原子命题): 事件 | null {
    this.校验命题归属(命题)
    return 命题.类型 === '事件断言' ? 命题.事件 : null
  }
  public 获得命题时间范围(命题: 原子命题): 时间范围 | null {
    this.校验命题归属(命题)
    switch (命题.类型) {
      case '事件断言':
        return 命题.事件.时间范围
      case '时限状态':
        return 命题.有效范围
      case '一般判断':
        return null
    }
  }
  public 范围包含(外: 时间范围, 内: 时间范围): boolean {
    if (this.获得时间范围(外.key) !== 外 || this.获得时间范围(内.key) !== 内)
      throw new Error('时间范围不属于当前内容模型')
    return 外 === 内 || this.包含可达.get(外.key)?.has(内.key) === true
  }
  private 检查引用(): void {
    let 问题: 规划问题[] = []
    let 实体 = new Set(this.数据.实体列表.map((x) => x.key)),
      范围 = new Set(this.数据.时间范围列表.map((x) => x.key)),
      事件 = new Set(this.数据.事件列表.map((x) => x.key)),
      命题 = new Set(this.数据.命题列表.map((x) => x.key))
    let 检查 = (集合: ReadonlySet<string>, key: string, 位置: string, 类别: string, 列表: string): void => {
      if (集合.has(key) === false)
        问题.push({ 位置, 原因: `引用的${类别} ${key} 不存在：在${列表}中声明它，或改为引用已声明的${类别}` })
    }
    let 语义 = (项: 内容传输数据['事件列表'][number]['核心发生'], 位置: string): void => {
      let 已用角色 = new Set<题元角色>()
      for (let 论元 of 项.论元) {
        检查(实体, 论元.实体key, 位置, '实体', '实体列表')
        if (已用角色.has(论元.角色)) {
          问题.push({
            位置,
            原因: `题元角色「${论元.角色}」重复；每个角色只能对应一个实体，并列参与者应合为一个实体，或拆成多个事件或命题`,
          })
        }
        已用角色.add(论元.角色)
      }
    }
    for (let 项 of this.数据.事件列表) {
      检查(范围, 项.时间范围key, `事件 ${项.key}`, '时间范围', '时间范围列表')
      语义(项.核心发生, `事件 ${项.key}`)
    }
    for (let 项 of this.数据.命题列表)
      switch (项.类型) {
        case '事件断言':
          检查(事件, 项.事件key, `命题 ${项.key}`, '事件', '事件列表')
          break
        case '时限状态':
          检查(范围, 项.有效范围key, `命题 ${项.key}`, '时间范围', '时间范围列表')
          语义(项.语义, `命题 ${项.key}`)
          break
        case '一般判断':
          语义(项.语义, `命题 ${项.key}`)
          break
      }
    for (let 边 of this.数据.事件先后) {
      检查(事件, 边.先key, '事件先后', '事件', '事件列表')
      检查(事件, 边.后key, '事件先后', '事件', '事件列表')
    }
    for (let 边 of this.数据.范围先后) {
      检查(范围, 边.先key, '范围先后', '时间范围', '时间范围列表')
      检查(范围, 边.后key, '范围先后', '时间范围', '时间范围列表')
    }
    for (let 边 of this.数据.范围包含) {
      检查(范围, 边.外key, '范围包含', '时间范围', '时间范围列表')
      检查(范围, 边.内key, '范围包含', '时间范围', '时间范围列表')
    }
    for (let 边 of this.数据.内容关系列表) {
      检查(命题, 边.源key, '内容关系', '命题', '命题列表')
      检查(命题, 边.目标key, '内容关系', '命题', '命题列表')
    }
    if (问题.length > 0) throw new 规划错误(问题)
  }
  private 校验命题归属(命题: 原子命题): void {
    if (this.获得命题(命题.key) !== 命题) throw new Error('命题不属于当前内容模型')
  }
  private 水合语义(输入: 内容传输数据['事件列表'][number]['核心发生']): 命题语义 {
    let 论元表: Partial<Record<题元角色, 话语实体>> = {}
    for (let 论元 of 输入.论元) {
      if (论元表[论元.角色] !== undefined) throw new Error(`谓词「${输入.谓词}」的题元角色「${论元.角色}」重复`)
      论元表[论元.角色] = this.获得实体(论元.实体key)
    }
    return Object.freeze({ 谓词: 输入.谓词, 论元表: Object.freeze(论元表) })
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

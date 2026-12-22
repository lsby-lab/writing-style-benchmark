import { 内容模型, type 事件, type 原子命题, type 时间范围, type 话语实体 } from './content-model.js'
import { 话语计划传输Schema, type 时体状态, type 话语计划传输数据 } from './discourse-schema.js'
import { 规划错误, type 规划问题 } from './plan-errors.js'

export type 时间参照 = Readonly<{ 时间范围: 时间范围; 参照事件: 事件 | null }>
export type 时间视角 =
  | Readonly<{ 类型: '主线' }>
  | Readonly<{ 类型: '局部回望'; 时间范围: 时间范围; 参照事件: 事件 | null }>
export type 呈现阶段 = '起始' | '持续' | '完成' | '不适用'
type 主线进度 = { 范围: ReadonlySet<时间范围>; 参照: ReadonlyMap<时间范围, ReadonlySet<事件>> }
export type 命题提及 = Readonly<{
  key: string
  命题: 原子命题
  叙述用途: '首次呈现' | '补充' | '复提'
  时体: 时体状态
  呈现阶段: 呈现阶段
  时间视角: 时间视角
}>

export type 话语片段 = Readonly<{
  key: string
  时间范围: 时间范围
  参照事件: 事件 | null
  视角主体: 话语实体 | null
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
    let 问题: 规划问题[] = []
    let 片段表 = new Map<string, 话语片段>()
    let 已提及命题 = new Set<原子命题>()
    let 已提及事件 = new Set<事件>()
    let 最近叙述事件 = new Map<时间范围, Set<事件>>()
    let 回忆返回栈: 话语片段[] = []
    let 已推进参照 = new Map<时间范围, Set<事件>>()
    let 已进入范围 = new Set<时间范围>()
    let 上一片段有效 = true
    let 未校验片段: string[] = []
    let 时间进度栈: Array<{ 范围: Set<时间范围>; 参照: Map<时间范围, Set<事件>>; 事件: Map<时间范围, Set<事件>> }> = []
    let 片段们: 话语片段[] = []
    for (let 项 of this.数据.片段列表) {
      let 起始问题数 = 问题.length
      let 前片段有效 = 上一片段有效
      上一片段有效 = false
      let 原范围 = new Set(已进入范围)
      let 原参照 = new Map([...已推进参照].map(([范围, 事件们]) => [范围, new Set(事件们)]))
      let 原事件 = new Map([...最近叙述事件].map(([范围, 事件们]) => [范围, new Set(事件们)]))
      let 原返回栈 = [...回忆返回栈]
      let 原进度栈 = 时间进度栈.map((进度) => ({
        范围: new Set(进度.范围),
        参照: new Map([...进度.参照].map(([范围, 事件们]) => [范围, new Set(事件们)])),
        事件: new Map([...进度.事件].map(([范围, 事件们]) => [范围, new Set(事件们)])),
      }))
      let 原命题 = new Set(已提及命题)
      let 原提及事件 = new Set(已提及事件)
      let 原提及表 = new Map(this.提及表)
      try {
        if (片段表.has(项.key)) throw new Error(`重复的话语片段 key：${项.key}`)
        if (项.目标字数[0] > 项.目标字数[1]) throw new Error(`片段 ${项.key} 字数区间倒置`)
        let 时间范围 = 内容.获得时间范围(项.时间范围key)
        let 参照事件 = 项.参照事件key === null ? null : 内容.获得事件(项.参照事件key)
        if (参照事件 !== null && 内容.范围包含(时间范围, 参照事件.时间范围) === false)
          throw new Error(`片段 ${项.key} 参照事件不属于当前时间范围`)
        let 视角主体 = 项.视角主体key === null ? null : 内容.获得实体(项.视角主体key)
        let 片段框架 = { key: 项.key, 时间范围, 参照事件, 视角主体, 进入方式: 项.进入方式 }
        if (前片段有效 === false) 未校验片段.push(项.key)
        if (前片段有效) {
          this.校验片段进入(
            片段框架,
            片段们.at(-1),
            回忆返回栈,
            { 范围: 已进入范围, 参照: 已推进参照 },
            时间进度栈.at(-1),
          )
          switch (项.进入方式.类型) {
            case '回忆':
              时间进度栈.push({ 范围: 已进入范围, 参照: 已推进参照, 事件: 最近叙述事件 })
              已进入范围 = new Set()
              已推进参照 = new Map()
              最近叙述事件 = new Map()
              break
            case '返回': {
              let 进度 = 时间进度栈.pop()
              if (进度 === undefined) throw new Error('返回时缺少原时间进度')
              已进入范围 = 进度.范围
              已推进参照 = 进度.参照
              最近叙述事件 = 进度.事件
              break
            }
            case '开篇':
            case '承接':
            case '细化':
            case '概括':
            case '转场':
              break
          }
          已进入范围.add(时间范围)
          let 之前参照 = new Set([...已推进参照.values()].flatMap((事件们) => [...事件们]))
          if (参照事件 !== null) {
            之前参照.add(参照事件)
            已推进参照.set(时间范围, 之前参照)
          }
        }
        let 提及列表 = 项.提及列表.flatMap((提及项): 命题提及[] => {
          try {
            if (this.提及表.has(提及项.key)) throw new Error(`重复的提及 key：${提及项.key}`)
            let 命题 = 内容.获得命题(提及项.命题key)
            if (命题.类型 === '事件断言' ? 提及项.呈现阶段 === '不适用' : 提及项.呈现阶段 !== '不适用')
              throw new Error(
                `呈现阶段与命题类型不一致；命题 ${命题.key}，类型 ${命题.类型}，当前值 ${提及项.呈现阶段}；合法选项：${命题.类型 === '事件断言' ? '起始、持续、完成（习惯重复事件同样适用）' : '不适用'}`,
              )
            let 视角: 时间视角 =
              提及项.时间视角.类型 === '主线'
                ? Object.freeze({ 类型: '主线' })
                : Object.freeze({
                    类型: '局部回望',
                    时间范围: 内容.获得时间范围(提及项.时间视角.时间范围key),
                    参照事件: 提及项.时间视角.参照事件key === null ? null : 内容.获得事件(提及项.时间视角.参照事件key),
                  })
            let 被谈范围 = 视角.类型 === '主线' ? 时间范围 : 视角.时间范围
            let 被谈参照 = 视角.类型 === '主线' ? 参照事件 : 视角.参照事件
            if (被谈参照 !== null && 内容.范围包含(被谈范围, 被谈参照.时间范围) === false)
              throw new Error(
                `局部参照事件 ${被谈参照.key} 属于 ${被谈参照.时间范围.key}，不属于被谈时间范围 ${被谈范围.key}；${this.获得回望建议(时间范围, 参照事件, 命题)}`,
              )
            if (视角.类型 === '局部回望') {
              let 更早 =
                内容.范围先于(被谈范围, 时间范围) ||
                (被谈参照 !== null && 参照事件 !== null && 内容.事件先于(被谈参照, 参照事件))
              if (更早 === false)
                throw new Error(
                  `局部回望必须有明确更早的时间参照；当前 ${时间范围.key}/${参照事件?.key ?? 'null'}，回望 ${被谈范围.key}/${被谈参照?.key ?? 'null'}；${this.获得回望建议(时间范围, 参照事件, 命题)}`,
                )
              if (提及项.时体 !== null && 提及项.时体 !== '已然' && 命题.类型 === '事件断言')
                throw new Error(`局部回望的具体事件须使用已然时体；${this.获得回望建议(时间范围, 参照事件, 命题)}`)
            }
            let 命题范围 = 内容.获得命题时间范围(命题)
            if (命题.类型 === '事件断言' && 命题范围 !== null && 内容.范围包含(被谈范围, 命题范围) === false)
              throw new Error('命题不属于被谈时间范围')
            if (命题.类型 === '时限状态' && 内容.范围包含(命题.有效范围, 被谈范围) === false)
              throw new Error('状态有效范围未覆盖被谈时间范围')
            let 命题事件 = 内容.获得命题事件(命题)
            if (
              视角.类型 === '局部回望' &&
              命题事件 !== null &&
              参照事件 !== null &&
              内容.事件先于(命题事件, 参照事件) === false
            )
              throw new Error(
                `回望事件 ${命题事件.key} 必须明确早于主线 ${参照事件.key}；${this.获得回望建议(时间范围, 参照事件, 命题)}`,
              )
            if (命题事件 !== null && 被谈参照 === null) throw new Error('描述具体事件，片段须提供参照事件')
            if (前片段有效)
              switch (提及项.叙述用途) {
                case '首次呈现':
                  if (已提及命题.has(命题)) throw new Error(`命题 ${命题.key} 被重复首次呈现`)
                  break
                case '补充':
                case '复提':
                  if (已提及命题.has(命题) === false && (命题事件 === null || 已提及事件.has(命题事件) === false)) {
                    throw new Error(`提及 ${提及项.key} 补充或回顾了尚未呈现的命题或事件`)
                  }
                  break
              }
            let 时体 = this.确定提及时体(命题, 被谈参照, 视角.类型 === '局部回望', 提及项.时体)
            if (前片段有效 && 命题事件 !== null && 视角.类型 === '主线') {
              let 最近事件 = new Set([...最近叙述事件.values()].flatMap((事件们) => [...事件们]))
              if ([...最近事件].some((之前) => 内容.事件先于(命题事件, 之前))) {
                throw new Error(`提及 ${提及项.key} 倒退到早先事件，须明确安排为回顾`)
              }

              最近事件.add(命题事件)
              最近叙述事件.set(时间范围, 最近事件)
            }
            if (命题事件 !== null) 已提及事件.add(命题事件)
            let 提及 = Object.freeze({
              时间视角: 视角,
              key: 提及项.key,
              命题,
              叙述用途: 提及项.叙述用途,
              时体,
              呈现阶段: 提及项.呈现阶段,
            })
            this.提及表.set(提及.key, 提及)
            已提及命题.add(命题)
            return [提及]
          } catch (错误) {
            问题.push({
              位置: `片段 ${项.key}/提及 ${提及项.key}`,
              原因: 错误 instanceof Error ? 错误.message : String(错误),
            })
            return []
          }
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
        if (问题.length === 起始问题数 && 前片段有效) {
          for (let 提及 of 提及列表) this.所属片段.set(提及, 片段)
          片段表.set(片段.key, 片段)
          片段们.push(片段)
          上一片段有效 = true
        }
      } catch (错误) {
        问题.push({
          位置: `片段 ${项.key}/进入方式与时间参照`,
          原因: `范围 ${项.时间范围key}，参照 ${项.参照事件key ?? 'null'}：${错误 instanceof Error ? 错误.message : String(错误)}`,
        })
      } finally {
        if (问题.length > 起始问题数 || 前片段有效 === false) {
          已进入范围 = 原范围
          已推进参照 = 原参照
          最近叙述事件 = 原事件
          回忆返回栈 = 原返回栈
          时间进度栈 = 原进度栈
          已提及命题 = 原命题
          已提及事件 = 原提及事件
          this.提及表.clear()
          for (let [key, 提及] of 原提及表) this.提及表.set(key, 提及)
        }
      }
    }
    if (未校验片段.length > 0)
      问题.push({
        位置: `片段 ${未校验片段.join('、')}`,
        原因: '这些片段排在出错的片段之后，进入方式与主线进度暂未校验，修好前面的问题后再检查',
      })
    if (回忆返回栈.length > 0 && 未校验片段.length === 0)
      问题.push({
        位置: '话语计划/回忆返回',
        原因: `话语计划的回忆片段缺少返回；待返回片段 ${回忆返回栈.map((片段) => 片段.key).join('、')}，请使用返回及返回片段key`,
      })
    if (问题.length > 0) throw new 规划错误(问题)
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
  public 获得提及时间参照(提及: 命题提及): 时间参照 {
    let 片段 = this.获得所属片段(提及)
    return 提及.时间视角.类型 === '主线'
      ? Object.freeze({ 时间范围: 片段.时间范围, 参照事件: 片段.参照事件 })
      : Object.freeze({ 时间范围: 提及.时间视角.时间范围, 参照事件: 提及.时间视角.参照事件 })
  }
  public 是局部回望(提及: 命题提及): boolean {
    this.获得所属片段(提及)
    return 提及.时间视角.类型 === '局部回望'
  }
  /** 导出时把由先后推出的时体填回。 */
  public 导出快照(): 话语计划传输数据 {
    let 快照 = structuredClone(this.数据)
    for (let 片段 of 快照.片段列表) for (let 提及 of 片段.提及列表) 提及.时体 = this.获得提及(提及.key).时体
    return 快照
  }

  private 获得回望建议(范围: 时间范围, 参照: 事件 | null, 命题: 原子命题): string {
    let 命题事件 = this.内容.获得命题事件(命题)
    let 可用 = this.内容
      .获得事件列表()
      .filter((事件) => (参照 !== null ? this.内容.事件先于(事件, 参照) : this.内容.范围先于(事件.时间范围, 范围)))
    可用 = 可用.filter((事件) =>
      命题事件 !== null
        ? 事件 === 命题事件 || this.内容.事件先于(命题事件, 事件)
        : 命题.类型 === '时限状态'
          ? this.内容.范围包含(命题.有效范围, 事件.时间范围)
          : true,
    )
    let 锚点 = 可用.map((事件) => `${事件.时间范围.key}/${事件.key}`).join('、')
    return `当前范围 ${范围.key}，主线参照 ${参照?.key ?? 'null'}，命题 ${命题.key}，事件 ${命题事件?.key ?? '无'}；可用更早锚点：${锚点 !== '' ? 锚点 : '无；改为主线或另建明确更晚参照片段'}`
  }

  /**
   * 事件与被谈参照的先后已知时，时体由先后推出：早于参照为已然，晚于参照为未然；局部回望的具体事件为已然。
   * 模型填写的时体须与推出的一致；先后未知时以模型填写的为准，且必须填写。
   */
  private 确定提及时体(命题: 原子命题, 参照: 事件 | null, 局部回望: boolean, 填写: 时体状态 | null): 时体状态 {
    let 事件 = this.内容.获得命题事件(命题)
    let 推出: 时体状态 | null = null
    if (事件 !== null && 参照 !== null) {
      if (this.内容.事件先于(事件, 参照)) 推出 = '已然'
      else if (this.内容.事件先于(参照, 事件)) 推出 = '未然'
    }
    if (推出 === null && 局部回望 && 命题.类型 === '事件断言') 推出 = '已然'
    if (推出 !== null) {
      if (填写 !== null && 填写 !== 推出)
        throw new Error(`命题 ${命题.key} 的时体应为${推出}（由事件与参照的先后推出），可直接填 null`)
      return 推出
    }
    if (填写 === null)
      throw new Error(
        `命题 ${命题.key} 与参照${参照 === null ? '（无）' : ` ${参照.key}`} 的先后未知，程序推不出时体，须自己填写`,
      )
    return 填写
  }

  private 校验片段进入(
    片段: Pick<话语片段, 'key' | '时间范围' | '参照事件' | '进入方式'>,
    前片段: 话语片段 | undefined,
    返回栈: 话语片段[],
    当前进度: 主线进度,
    返回进度: 主线进度 | undefined,
  ): void {
    try {
      this.验证进入进度(片段, 当前进度, 返回进度)
      this.验证进入规则(片段, 前片段, 返回栈)
    } catch (错误) {
      let 类型们 = ['开篇', '承接', '细化', '概括', '转场', '回忆'] satisfies Array<话语片段['进入方式']['类型']>
      let 选项: 话语片段['进入方式'][] = 类型们.map((类型) => ({ 类型 }))
      let 目标 = 返回栈.at(-1)
      if (目标 !== undefined) 选项.push({ 类型: '返回', 返回片段key: 目标.key })
      let 合法 = 选项.filter((进入方式): boolean => {
        try {
          this.验证进入进度({ ...片段, 进入方式 }, 当前进度, 返回进度)
          this.验证进入规则({ ...片段, 进入方式 }, 前片段, [...返回栈])
          return true
        } catch {
          return false
        }
      })
      let 关系 = 前片段 === undefined ? '无前片段' : this.描述范围关系(前片段.时间范围, 片段.时间范围)
      throw new Error(
        `${错误 instanceof Error ? 错误.message : String(错误)}；前片段 ${前片段?.key ?? '无'}/${前片段?.时间范围.key ?? '无'} → 当前片段 ${片段.key}/${片段.时间范围.key}；实际关系：${关系}；当前进入方式 ${JSON.stringify(片段.进入方式)}；当前范围与参照的合法选项：${JSON.stringify(合法)}${合法.length === 0 ? '，须先调整范围或参照' : ''}。回忆结束必须返回。`,
      )
    }
  }

  private 验证进入进度(
    片段: Pick<话语片段, 'key' | '时间范围' | '参照事件' | '进入方式'>,
    当前: 主线进度,
    返回: 主线进度 | undefined,
  ): void {
    let 进度 = 当前
    switch (片段.进入方式.类型) {
      case '回忆':
        return
      case '返回':
        if (返回 === undefined) throw new Error('返回时缺少原时间进度')
        进度 = 返回
        break
      case '开篇':
      case '承接':
      case '细化':
      case '概括':
      case '转场':
        break
    }
    if ([...进度.范围].some((之前) => this.内容.范围先于(片段.时间范围, 之前)))
      throw new Error(`范围 ${片段.时间范围.key} 早于主线已进入范围，须使用回忆或局部回望`)
    let 参照 = 片段.参照事件
    if (
      参照 !== null &&
      [...进度.参照.values()].some((事件们) => [...事件们].some((之前) => this.内容.事件先于(参照, 之前)))
    )
      throw new Error(`片段 ${片段.key} 的时间参照早于该范围已推进的位置，叙述参照倒退`)
  }

  private 描述范围关系(前: 时间范围, 后: 时间范围): string {
    if (前 === 后) return '相同范围'
    if (this.内容.范围包含(前, 后)) return '前范围严格包含后范围'
    if (this.内容.范围包含(后, 前)) return '后范围严格包含前范围'
    if (this.内容.范围先于(前, 后)) return '前范围明确早于后范围，未声明包含'
    if (this.内容.范围先于(后, 前)) return '后范围明确早于前范围，未声明包含'
    return '先后未定，未声明包含'
  }

  private 验证进入规则(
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
        if (片段.时间范围 !== 前片段.时间范围) {
          let 建议 = this.内容.范围包含(前片段.时间范围, 片段.时间范围)
            ? '细化'
            : this.内容.范围包含(片段.时间范围, 前片段.时间范围)
              ? '概括'
              : '转场或回忆'
          throw new Error(
            `承接片段必须保持时间范围；前片段 ${前片段.key}/${前片段.时间范围.key} → ${片段.key}/${片段.时间范围.key}，应选择${建议}`,
          )
        }
        this.校验参照推进(前片段, 片段)
        break
      case '细化':
        if (片段.时间范围 === 前片段.时间范围 || this.内容.范围包含(前片段.时间范围, 片段.时间范围) === false)
          throw new Error(`细化须从父范围 ${前片段.时间范围.key} 进入严格子范围 ${片段.时间范围.key}`)
        this.校验参照推进(前片段, 片段)
        break
      case '概括':
        if (片段.时间范围 === 前片段.时间范围 || this.内容.范围包含(片段.时间范围, 前片段.时间范围) === false)
          throw new Error(`概括须从子范围 ${前片段.时间范围.key} 回到严格父范围 ${片段.时间范围.key}`)
        this.校验参照推进(前片段, 片段)
        break
      case '转场':
        if (
          片段.时间范围 !== 前片段.时间范围 &&
          (this.内容.范围包含(片段.时间范围, 前片段.时间范围) || this.内容.范围包含(前片段.时间范围, 片段.时间范围))
        )
          throw new Error('父子时间范围切换须使用细化或概括')
        if (this.内容.范围先于(片段.时间范围, 前片段.时间范围)) throw new Error('切入更早时间范围须声明回忆')
        break
      case '回忆':
        if (this.内容.范围先于(片段.时间范围, 前片段.时间范围) === false)
          throw new Error('回忆时间范围须明确早于原片段')
        返回栈.push(前片段)
        break
      case '返回': {
        let 目标 = 返回栈.at(-1)
        if (目标 === undefined || 片段.进入方式.返回片段key !== 目标.key || 片段.时间范围 !== 目标.时间范围) {
          throw new Error('返回片段必须回到最近一次进入回忆前的片段时间范围')
        }
        this.校验参照推进(目标, 片段)
        返回栈.pop()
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

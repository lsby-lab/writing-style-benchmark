import type { 写作IR } from '../ir/ir.js'
import { 合并并裁决JSON, 深拷贝, type 冲突裁决器 } from '../ir/json-merge.js'
import type { 流水线节点, 节点产出, 节点输入 } from './pipeline-node.js'

export type 流水线边 = Readonly<{ 从: string; 到: string }>

export type 流水线节点条目 = Readonly<{ 名称: string; 节点: 流水线节点<unknown> }>

export type 流水线执行结果 = Readonly<{ 出口产出表: ReadonlyMap<string, 节点产出>; 最终IR: 写作IR | null }>

/**
 * 流水线是由流水线节点和有向边组成的有向无环图。
 * 里面维护了节点集合、拓扑执行顺序以及构造期通过的图结构与动态行多态槽位契约；
 * 它自身不硬性限定起点与终点的端口形态，而是把业务级首尾约束交给外部检查阶段。
 * 可以通过它按拓扑依赖并发调度各节点，并返回全部出口产出与最终中间表示。
 */
export class 流水线 {
  private readonly 节点表: ReadonlyMap<string, 流水线节点<unknown>>
  private readonly 父表: ReadonlyMap<string, ReadonlySet<string>>
  private readonly 子表: ReadonlyMap<string, ReadonlySet<string>>
  private readonly 祖先表: ReadonlyMap<string, ReadonlySet<string>>
  private readonly 拓扑序: readonly string[]
  private readonly 入口节点们: readonly string[]
  private readonly 出口节点们: readonly string[]

  public constructor(
    节点列表: readonly 流水线节点条目[],
    边列表: readonly 流水线边[],
    已有槽位: ReadonlySet<string> = new Set(),
  ) {
    let 问题: string[] = []
    let 节点表 = new Map<string, 流水线节点<unknown>>()
    let 父表 = new Map<string, Set<string>>()
    let 子表 = new Map<string, Set<string>>()

    for (let 条目 of 节点列表) {
      if (节点表.has(条目.名称)) {
        问题.push(`重复的流水线节点名称：${条目.名称}`)
        continue
      }
      节点表.set(条目.名称, 条目.节点)
      父表.set(条目.名称, new Set())
      子表.set(条目.名称, new Set())
    }
    if (节点表.size === 0) 问题.push('流水线至少需要一个节点')

    let 边去重 = new Set<string>()
    for (let 边 of 边列表) {
      if (节点表.has(边.从) === false || 节点表.has(边.到) === false) {
        问题.push(`边「${边.从} → ${边.到}」引用了不存在的节点`)
        continue
      }
      if (边.从 === 边.到) {
        问题.push(`边「${边.从} → ${边.到}」不能连接节点自身`)
        continue
      }
      let 边键 = `${边.从}\u0000${边.到}`
      if (边去重.has(边键)) continue
      边去重.add(边键)

      let 从节点 = 节点表.get(边.从)
      let 到节点 = 节点表.get(边.到)
      if (从节点 !== undefined && 到节点 !== undefined) {
        let 从输出 = 从节点.获得说明书().输出.形态
        let 到输入 = 到节点.获得说明书().输入.形态
        if (从输出 !== 到输入) {
          问题.push(`边「${边.从} → ${边.到}」端口形态不匹配：上游输出「${从输出}」，下游需要「${到输入}」`)
        }
      }
      父表.get(边.到)?.add(边.从)
      子表.get(边.从)?.add(边.到)
    }

    let 入度 = new Map([...父表].map(([名称, 父们]) => [名称, 父们.size]))
    let 队列 = [...节点表.keys()].filter((名称) => 入度.get(名称) === 0)
    let 拓扑序: string[] = []
    while (队列.length > 0) {
      let 当前 = 队列.shift() as string
      拓扑序.push(当前)
      for (let 子 of 子表.get(当前) ?? []) {
        let 剩余 = (入度.get(子) ?? 0) - 1
        入度.set(子, 剩余)
        if (剩余 === 0) 队列.push(子)
      }
    }
    if (拓扑序.length !== 节点表.size) {
      let 环上 = [...入度].filter(([, 度]) => 度 > 0).map(([名称]) => 名称)
      问题.push(`流水线存在环路，涉及节点：${环上.join('、')}`)
    }

    // 沿拓扑序检查动态行多态槽位（结合外部传入的已有槽位）
    let 祖先表 = new Map<string, Set<string>>()
    let 节点槽位产出 = new Map<string, Set<string>>()
    for (let 名称 of 拓扑序) {
      let 祖先们 = new Set<string>()
      let 累计槽位 = new Set<string>(已有槽位)
      for (let 父 of 父表.get(名称) ?? []) {
        祖先们.add(父)
        for (let 祖 of 祖先表.get(父) ?? []) 祖先们.add(祖)
      }
      for (let 祖 of 祖先们) {
        for (let 槽 of 节点槽位产出.get(祖) ?? []) 累计槽位.add(槽)
      }
      祖先表.set(名称, 祖先们)

      let 节点 = 节点表.get(名称)
      if (节点 !== undefined) {
        let 书 = 节点.获得说明书()
        if (书.输入.形态 === '中间表示') {
          let 缺失 = 书.输入.槽位.filter((槽) => 累计槽位.has(槽) === false)
          if (缺失.length > 0) {
            问题.push(`节点「${名称}」缺少前置槽位：${缺失.join('、')}`)
          }
        }
        let 本节点产出 = new Set(书.输出.形态 === '中间表示' ? 书.输出.槽位 : [])
        节点槽位产出.set(名称, 本节点产出)
      }
    }

    if (问题.length > 0) {
      throw new Error(`流水线校验失败：\n${问题.map((项) => `- ${项}`).join('\n')}`)
    }

    this.节点表 = 节点表
    this.父表 = 父表
    this.子表 = 子表
    this.祖先表 = 祖先表
    this.拓扑序 = Object.freeze(拓扑序)
    this.入口节点们 = Object.freeze([...节点表.keys()].filter((名称) => (父表.get(名称)?.size ?? 0) === 0))
    this.出口节点们 = Object.freeze([...节点表.keys()].filter((名称) => (子表.get(名称)?.size ?? 0) === 0))
  }

  public 获得拓扑序(): readonly string[] {
    return this.拓扑序
  }

  public 获得入口节点名列表(): readonly string[] {
    return this.入口节点们
  }

  public 获得出口节点名列表(): readonly string[] {
    return this.出口节点们
  }

  public 获得节点(名称: string): 流水线节点<unknown> {
    let 节点 = this.节点表.get(名称)
    if (节点 === undefined) throw new Error(`不存在的流水线节点：${名称}`)
    return 节点
  }

  /**
   * 按拓扑序并发执行全部节点；节点直接接收完整 IR 并返回修改后的完整 IR，
   * 多分支汇合时通过 JSON 三方合并自动合并无冲突改动，冲突时交由冲突裁决器处理。
   */
  public async 执行(初始输入: 节点输入, 裁决器?: 冲突裁决器, 串行 = false): Promise<流水线执行结果> {
    let 产出表 = new Map<string, 节点产出>()
    let 完成表 = new Map<string, Promise<void>>()
    let 基础IR: 写作IR = 初始输入.形态 === '中间表示' ? 深拷贝(初始输入.ir) : { 任务摘要: 初始输入.文本, 发声者们: [] }

    let 找公共基线IR = (节点列表: readonly string[]): 写作IR => {
      if (节点列表.length === 0) return 基础IR
      let 公共集合 = new Set<string>(this.祖先表.get(节点列表[0] as string) ?? [])
      for (let i = 1; i < 节点列表.length; i++) {
        let 当前祖先 = this.祖先表.get(节点列表[i] as string) ?? new Set<string>()
        公共集合 = new Set([...公共集合].filter((x) => 当前祖先.has(x)))
      }
      for (let i = this.拓扑序.length - 1; i >= 0; i--) {
        let 候选 = this.拓扑序[i]
        if (候选 === undefined || !公共集合.has(候选)) continue
        let 产物 = 产出表.get(候选)
        if (产物?.形态 === '中间表示') return 产物.ir
      }
      return 基础IR
    }

    let 合并缓存 = new Map<string, Promise<写作IR>>()
    let 合并分支IR列表 = async (来源节点们: readonly string[]): Promise<写作IR> => {
      let ir来源们 = 来源节点们.filter((父) => 产出表.get(父)?.形态 === '中间表示')
      if (ir来源们.length === 0) return 深拷贝(基础IR)
      if (ir来源们.length === 1) {
        let 产物 = 产出表.get(ir来源们[0] as string)
        return 产物?.形态 === '中间表示' ? 深拷贝(产物.ir) : 深拷贝(基础IR)
      }
      let 缓存键 = [...ir来源们].sort().join('\u0000')
      let 已有 = 合并缓存.get(缓存键)
      if (已有 !== undefined) return 深拷贝(await 已有)

      let 合并任务 = (async (): Promise<写作IR> => {
        let 基线 = 找公共基线IR(ir来源们)
        let 首个产物 = 产出表.get(ir来源们[0] as string)
        let 累计: 写作IR = 首个产物?.形态 === '中间表示' ? 深拷贝(首个产物.ir) : 深拷贝(基础IR)
        for (let i = 1; i < ir来源们.length; i++) {
          let 下一产物 = 产出表.get(ir来源们[i] as string)
          if (下一产物?.形态 !== '中间表示') continue
          累计 = (await 合并并裁决JSON(基线, 累计, 下一产物.ir, 裁决器)) as 写作IR
        }
        return 累计
      })()
      合并缓存.set(缓存键, 合并任务)
      return 深拷贝(await 合并任务)
    }

    let 构造节点输入 = async (名称: string): Promise<节点输入> => {
      let 节点 = this.获得节点(名称)
      if (节点.获得说明书().输入.形态 === '自然语言') {
        if (this.入口节点们.includes(名称) && 初始输入.形态 === '自然语言') {
          return 初始输入
        }
        let 上游文本 = [...(this.父表.get(名称) ?? [])]
          .map((父) => 产出表.get(父))
          .find((产物): 产物 is Extract<节点产出, { 形态: '自然语言' }> => 产物?.形态 === '自然语言')?.文本
        return { 形态: '自然语言', 文本: 上游文本 ?? (初始输入.形态 === '自然语言' ? 初始输入.文本 : '') }
      }

      let 父节点们 = [...(this.父表.get(名称) ?? [])]
      return { 形态: '中间表示', ir: await 合并分支IR列表(父节点们) }
    }

    let 启动 = (名称: string): Promise<void> => {
      let 已有 = 完成表.get(名称)
      if (已有 !== undefined) return 已有
      let 任务 = (async (): Promise<void> => {
        await Promise.all([...(this.父表.get(名称) ?? [])].map((父) => 启动(父)))
        let 节点 = this.获得节点(名称)
        let 输入 = await 构造节点输入(名称)
        let 产出 = await 节点.运行(输入)
        产出表.set(名称, 产出)
      })()
      完成表.set(名称, 任务)
      return 任务
    }

    if (串行) {
      for (let 名称 of this.拓扑序) {
        await 启动(名称)
      }
    } else {
      await Promise.all(this.拓扑序.map((名称) => 启动(名称)))
    }

    let 末端IR节点们: string[] = []
    for (let 名称 of this.拓扑序) {
      let 产物 = 产出表.get(名称)
      if (产物?.形态 !== '中间表示') continue
      let 子们 = [...(this.子表.get(名称) ?? [])]
      let 有IR后继 = 子们.some((子) => 产出表.get(子)?.形态 === '中间表示')
      if (!有IR后继) 末端IR节点们.push(名称)
    }
    let 最终IR =
      末端IR节点们.length > 0
        ? await 合并分支IR列表(末端IR节点们)
        : 初始输入.形态 === '中间表示'
          ? 深拷贝(基础IR)
          : null

    let 出口产出表 = new Map<string, 节点产出>()
    for (let 出口 of this.出口节点们) {
      let 产物 = 产出表.get(出口)
      if (产物 !== undefined) 出口产出表.set(出口, 产物)
    }

    return { 出口产出表, 最终IR }
  }
}

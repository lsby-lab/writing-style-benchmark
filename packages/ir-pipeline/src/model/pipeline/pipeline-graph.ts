import { z } from 'zod'
import { 提及标注槽位, 获得层序号, type 写作IR槽位 } from '../ir/ir.js'
import type { 讲述计划 } from '../ir/narration-plan.js'
import { 规划错误, type 规划问题 } from '../ir/plan-errors.js'
import type { 发声者表 } from '../ir/speaker.js'
import { 渲染参数Schema, type 渲染参数 } from '../render/render-params.js'
import { 获得理论层, type 作用对象, type 理论标识 } from '../theories/type/theory-types.js'
import { 理论标识列表, 获得理论定义 } from './theory-registry.js'

export let 作用对象Schema = z.discriminatedUnion('类型', [
  z.object({ 类型: z.literal('整篇') }).strict(),
  z.object({ 类型: z.literal('发声者'), 发声者key: z.string().trim().min(1) }).strict(),
  z
    .object({
      类型: z.literal('发声者对'),
      说话方key: z.string().trim().min(1),
      听话方key: z.string().trim().min(1).nullable().describe('听话方是读者或观众时填 null'),
    })
    .strict(),
])

let 理论节点Schema = z
  .object({
    类型: z.literal('理论'),
    key: z.string().trim().min(1),
    理论: z.enum(理论标识列表),
    作用对象: 作用对象Schema,
    参数: z.record(z.string(), z.unknown()).describe('该理论参数协议要求的全部字段'),
  })
  .strict()

/** 修复阶段的节点只有理论节点，并可限定只处理部分节拍。 */
export let 修复节点Schema = 理论节点Schema
  .extend({
    限定节拍key列表: z
      .array(z.string().trim().min(1))
      .min(1)
      .nullable()
      .describe('只处理这些节拍中的提及；填 null 表示处理作用对象的全部提及'),
  })
  .strict()

export let 节点Schema = z.discriminatedUnion('类型', [
  理论节点Schema,
  z
    .object({
      类型: z.literal('待细化'),
      key: z.string().trim().min(1),
      说明: z.string().trim().min(1).describe('这一块之后要做什么'),
    })
    .strict(),
  z.object({ 类型: z.literal('渲染'), key: z.string().trim().min(1), 参数: 渲染参数Schema }).strict(),
])

export let 边Schema = z
  .object({ 从: z.string().trim().min(1), 到: z.string().trim().min(1) })
  .strict()
  .describe('「到」节点在「从」节点之后执行，并能读到「从」节点及其全部上游的产物')

export type 节点传输数据 = z.infer<typeof 节点Schema> | z.infer<typeof 修复节点Schema>
export type 边传输数据 = z.infer<typeof 边Schema>

export type 理论节点 = Readonly<{
  key: string
  类型: '理论'
  理论: 理论标识
  作用对象: 作用对象
  参数: unknown
  /** 修复阶段限定处理的节拍；null 表示处理作用对象的全部提及。 */
  限定节拍: readonly string[] | null
}>

/** 修复阶段的图从已有的中间表示出发：已有槽位视为上游已经提供。 */
export type 修复上下文 = Readonly<{ 讲述: 讲述计划; 已有槽位: ReadonlySet<写作IR槽位> }>
export type 待细化节点 = Readonly<{ key: string; 类型: '待细化'; 说明: string }>
export type 渲染节点 = Readonly<{ key: string; 类型: '渲染'; 参数: 渲染参数 }>
export type 流水线节点 = 理论节点 | 待细化节点 | 渲染节点

export type 子图替换 = Readonly<{ 待细化key: string; 节点列表: readonly 节点传输数据[]; 边列表: readonly 边传输数据[] }>

function 描述作用对象(对象: 作用对象): string {
  switch (对象.类型) {
    case '整篇':
      return '整篇'
    case '发声者':
      return `发声者 ${对象.发声者key}`
    case '发声者对':
      return `发声者对 ${对象.说话方key}→${对象.听话方key ?? '读者'}`
  }
}

/**
 * 流水线图是由理论节点、待细化节点与唯一的渲染节点组成的有向无环图。
 * 边表示执行先后与可见性：节点只能读到其祖先节点的产物，彼此没有路径相连的节点并行执行、互不可见。
 * 构造时校验结构；全部细化完成后再用「校验完整」检查依赖与渲染终点。
 */
export class 流水线图 {
  private readonly 发声者: 发声者表
  private readonly 节点表: ReadonlyMap<string, 流水线节点>
  private readonly 边们: readonly 边传输数据[]
  private readonly 父表 = new Map<string, Set<string>>()
  private readonly 子表 = new Map<string, Set<string>>()
  private readonly 拓扑序: readonly string[]
  private readonly 修复: 修复上下文 | null

  public constructor(
    发声者: 发声者表,
    节点列表: readonly 节点传输数据[],
    边列表: readonly 边传输数据[],
    修复: 修复上下文 | null = null,
  ) {
    this.发声者 = 发声者
    this.修复 = 修复
    let 问题: 规划问题[] = []
    let 节点表 = new Map<string, 流水线节点>()
    let 已用范围 = new Set<string>()
    for (let 项 of 节点列表) {
      let 位置 = `节点 ${项.key}`
      if (节点表.has(项.key)) {
        问题.push({ 位置, 原因: '节点 key 重复' })
        continue
      }
      switch (项.类型) {
        case '待细化':
          if (修复 !== null) 问题.push({ 位置, 原因: '修复阶段不使用待细化节点' })
          节点表.set(项.key, Object.freeze({ ...项 }))
          break
        case '渲染':
          if (修复 !== null) 问题.push({ 位置, 原因: '修复阶段不需要渲染节点，修复完成后会自动成文' })
          节点表.set(项.key, Object.freeze({ key: 项.key, 类型: 项.类型, 参数: 渲染参数Schema.parse(项.参数) }))
          break
        case '理论': {
          let 节点问题 = this.校验理论节点(项)
          问题.push(...节点问题.map((原因) => ({ 位置, 原因 })))
          let 范围标识 = `${项.理论}@${描述作用对象(项.作用对象)}`
          if (已用范围.has(范围标识))
            问题.push({
              位置,
              原因: `「${项.理论}」在${描述作用对象(项.作用对象)}上已有节点，同一理论在同一作用对象上只能出现一次`,
            })
          已用范围.add(范围标识)
          if (节点问题.length === 0) {
            let 参数 = 获得理论定义(项.理论).参数Schema.parse(项.参数)
            let 限定节拍 = '限定节拍key列表' in 项 ? 项.限定节拍key列表 : null
            节点表.set(
              项.key,
              Object.freeze({ key: 项.key, 类型: 项.类型, 理论: 项.理论, 作用对象: 项.作用对象, 参数, 限定节拍 }),
            )
          }
          break
        }
      }
    }
    let 渲染节点们 = [...节点表.values()].filter((节点) => 节点.类型 === '渲染')
    if (渲染节点们.length > 1) 问题.push({ 位置: '节点列表', 原因: '只能有一个渲染节点' })

    let 边集合 = new Set<string>()
    let 有效边: 边传输数据[] = []
    for (let 项 of 节点列表) {
      this.父表.set(项.key, new Set())
      this.子表.set(项.key, new Set())
    }
    for (let 边 of 边列表) {
      let 位置 = `边 ${边.从}→${边.到}`
      if (this.父表.has(边.从) === false || this.父表.has(边.到) === false) {
        问题.push({ 位置, 原因: '边引用了不存在的节点' })
        continue
      }
      if (边.从 === 边.到) {
        问题.push({ 位置, 原因: '边不能连接节点自身' })
        continue
      }
      if (节点表.get(边.从)?.类型 === '渲染') 问题.push({ 位置, 原因: '渲染节点必须是最后一步，不能有出边' })
      let 从节点 = 节点表.get(边.从)
      let 到节点 = 节点表.get(边.到)
      if (从节点?.类型 === '理论' && 到节点?.类型 === '理论') {
        let 从层 = 获得理论层(获得理论定义(从节点.理论).说明书)
        let 到层 = 获得理论层(获得理论定义(到节点.理论).说明书)
        if (获得层序号(从层) > 获得层序号(到层))
          问题.push({
            位置,
            原因: `${从层}层的「${从节点.理论}」不能排在${到层}层的「${到节点.理论}」之前：外层依赖内层，不能反过来`,
          })
      }
      let 标识 = `${边.从}\u0000${边.到}`
      if (边集合.has(标识)) continue
      边集合.add(标识)
      有效边.push(边)
      this.父表.get(边.到)?.add(边.从)
      this.子表.get(边.从)?.add(边.到)
    }
    let 入度 = new Map([...this.父表].map(([key, 父们]) => [key, 父们.size]))
    let 队列 = 节点列表.map((节点) => 节点.key).filter((key) => 入度.get(key) === 0)
    let 拓扑序: string[] = []
    while (队列.length > 0) {
      let key = 队列.shift() as string
      拓扑序.push(key)
      for (let 子 of this.子表.get(key) ?? []) {
        let 剩余 = (入度.get(子) ?? 0) - 1
        入度.set(子, 剩余)
        if (剩余 === 0) 队列.push(子)
      }
    }
    if (拓扑序.length !== this.父表.size) {
      let 环上 = [...入度].filter(([, 度]) => 度 > 0).map(([key]) => key)
      问题.push({ 位置: '边列表', 原因: `图中有环，涉及节点：${环上.join('、')}` })
    }
    if (问题.length > 0) throw new 规划错误(问题)
    this.节点表 = 节点表
    this.边们 = Object.freeze(有效边)
    this.拓扑序 = Object.freeze(拓扑序)
  }

  /** 把待细化节点换成子图：原入边接到子图的起点，原出边从子图的终点接出；子图的边也可以连到图中已有节点。 */
  public 替换(替换列表: readonly 子图替换[]): 流水线图 {
    let 问题: 规划问题[] = []
    let 节点列表: 节点传输数据[] = this.导出快照().节点列表
    let 边列表: 边传输数据[] = this.导出快照().边列表
    for (let 替换 of 替换列表) {
      let 位置 = `替换 ${替换.待细化key}`
      let 原节点 = 节点列表.find((节点) => 节点.key === 替换.待细化key)
      if (原节点 === undefined || 原节点.类型 !== '待细化') {
        问题.push({ 位置, 原因: '只能替换图中现有的待细化节点' })
        continue
      }
      if (替换.节点列表.length === 0) {
        问题.push({ 位置, 原因: '子图至少要有一个节点' })
        continue
      }
      let 新keys = new Set(替换.节点列表.map((节点) => 节点.key))
      let 内部边 = 替换.边列表.filter((边) => 新keys.has(边.从) && 新keys.has(边.到))
      let 起点们 = [...新keys].filter((key) => 内部边.some((边) => 边.到 === key) === false)
      let 终点们 = [...新keys].filter((key) => 内部边.some((边) => 边.从 === key) === false)
      let 入边 = 边列表.filter((边) => 边.到 === 替换.待细化key)
      let 出边 = 边列表.filter((边) => 边.从 === 替换.待细化key)
      for (let 边 of 替换.边列表) {
        if (边.从 === 替换.待细化key || 边.到 === 替换.待细化key)
          问题.push({ 位置, 原因: '子图的边不能连到被替换的节点本身' })
      }
      节点列表 = [...节点列表.filter((节点) => 节点.key !== 替换.待细化key), ...替换.节点列表]
      边列表 = [
        ...边列表.filter((边) => 边.从 !== 替换.待细化key && 边.到 !== 替换.待细化key),
        ...替换.边列表,
        ...入边.flatMap((边) => 起点们.map((起点) => ({ 从: 边.从, 到: 起点 }))),
        ...出边.flatMap((边) => 终点们.map((终点) => ({ 从: 终点, 到: 边.到 }))),
      ]
    }
    if (问题.length > 0) throw new 规划错误(问题)
    return new 流水线图(this.发声者, 节点列表, 边列表, this.修复)
  }

  /** 细化全部完成后的检查：没有待细化节点，渲染是唯一终点，每个节点的硬依赖都由祖先提供。 */
  public 校验完整(): void {
    let 问题: 规划问题[] = []
    let 待细化 = this.获得待细化节点列表()
    if (待细化.length > 0)
      问题.push({ 位置: '节点列表', 原因: `仍有待细化节点：${待细化.map((节点) => 节点.key).join('、')}` })
    let 渲染 = this.获得渲染节点或空()
    if (渲染 === null) 问题.push({ 位置: '节点列表', 原因: '缺少渲染节点' })
    else {
      let 渲染祖先 = this.获得祖先(渲染.key)
      let 未汇入 = [...this.节点表.keys()].filter((key) => key !== 渲染.key && 渲染祖先.has(key) === false)
      if (未汇入.length > 0)
        问题.push({
          位置: `节点 ${渲染.key}`,
          原因: `渲染必须在所有节点之后，以下节点没有通向渲染的路径：${未汇入.join('、')}`,
        })
      if (this.祖先含理论(渲染.key, '叙事结构') === false)
        问题.push({ 位置: `节点 ${渲染.key}`, 原因: '渲染之前必须有叙事结构节点' })
    }
    for (let 节点 of this.节点表.values()) {
      if (节点.类型 !== '理论') continue
      for (let 依赖 of 获得理论定义(节点.理论).说明书.硬依赖) {
        if (this.祖先含理论(节点.key, 依赖) === false)
          问题.push({
            位置: `节点 ${节点.key}`,
            原因: `「${节点.理论}」硬依赖「${依赖}」，但它的上游没有「${依赖}」节点`,
          })
      }
    }
    if (问题.length > 0) throw new 规划错误(问题)
  }

  /** 修复图的检查：至少一个节点，每个节点的硬依赖由祖先或已有的中间表示提供。 */
  public 校验修复完整(): void {
    if (this.修复 === null) throw new Error('只有修复阶段的图才能做修复检查')
    let 已有槽位 = this.修复.已有槽位
    let 问题: 规划问题[] = []
    if (this.节点表.size === 0) 问题.push({ 位置: '节点列表', 原因: '修复流水线至少要有一个节点' })
    for (let 节点 of this.节点表.values()) {
      if (节点.类型 !== '理论') continue
      for (let 依赖 of 获得理论定义(节点.理论).说明书.硬依赖) {
        if (已有槽位.has(获得理论定义(依赖).说明书.写入) === false && this.祖先含理论(节点.key, 依赖) === false)
          问题.push({
            位置: `节点 ${节点.key}`,
            原因: `「${节点.理论}」硬依赖「${依赖}」，但中间表示里没有它的产物，上游也没有「${依赖}」节点`,
          })
      }
    }
    if (问题.length > 0) throw new 规划错误(问题)
  }

  public 获得节点(key: string): 流水线节点 {
    let 节点 = this.节点表.get(key)
    if (节点 === undefined) throw new Error(`不存在的流水线节点：${key}`)
    return 节点
  }

  /** 按拓扑顺序返回全部节点：每个节点都排在它的所有祖先之后。 */
  public 获得拓扑序节点列表(): readonly 流水线节点[] {
    return Object.freeze(this.拓扑序.map((key) => this.获得节点(key)))
  }

  public 获得父节点列表(key: string): readonly 流水线节点[] {
    return Object.freeze([...(this.父表.get(key) ?? [])].map((父) => this.获得节点(父)))
  }

  public 获得祖先(key: string): ReadonlySet<string> {
    let 结果 = new Set<string>()
    let 栈 = [...(this.父表.get(key) ?? [])]
    while (栈.length > 0) {
      let 当前 = 栈.pop() as string
      if (结果.has(当前)) continue
      结果.add(当前)
      栈.push(...(this.父表.get(当前) ?? []))
    }
    return 结果
  }

  public 获得待细化节点列表(): readonly 待细化节点[] {
    return Object.freeze([...this.节点表.values()].filter((节点): 节点 is 待细化节点 => 节点.类型 === '待细化'))
  }

  public 获得渲染节点(): 渲染节点 {
    let 节点 = this.获得渲染节点或空()
    if (节点 === null) throw new Error('流水线没有渲染节点')
    return 节点
  }

  public 导出快照(): { 节点列表: 节点传输数据[]; 边列表: 边传输数据[] } {
    return {
      节点列表: this.拓扑序.map((key) => {
        let 节点 = this.获得节点(key)
        if (节点.类型 !== '理论') return structuredClone(节点)
        let { 限定节拍, ...其余 } = 节点
        let 参数 = structuredClone(节点.参数) as Record<string, unknown>
        return this.修复 === null
          ? { ...其余, 参数 }
          : { ...其余, 参数, 限定节拍key列表: 限定节拍 === null ? null : [...限定节拍] }
      }),
      边列表: this.边们.map((边) => ({ ...边 })),
    }
  }

  private 获得渲染节点或空(): 渲染节点 | null {
    return [...this.节点表.values()].find((节点): 节点 is 渲染节点 => 节点.类型 === '渲染') ?? null
  }

  private 祖先含理论(key: string, 理论: 理论标识): boolean {
    return [...this.获得祖先(key)].some((祖先) => {
      let 节点 = this.节点表.get(祖先)
      return 节点?.类型 === '理论' && 节点.理论 === 理论
    })
  }

  private 校验理论节点(项: Extract<节点传输数据, { 类型: '理论' }>): string[] {
    let 定义 = 获得理论定义(项.理论)
    let 说明书 = 定义.说明书
    let 问题: string[] = []
    let 限定节拍 = '限定节拍key列表' in 项 ? 项.限定节拍key列表 : null
    if (this.修复 === null) {
      if (限定节拍 !== null) 问题.push('只有修复阶段的节点才能限定节拍')
    } else {
      let 层 = 获得理论层(说明书)
      if (层 !== '表达') 问题.push(`修复阶段只能使用表达层理论，「${项.理论}」属于${层}层`)
      if (限定节拍 !== null) {
        if (提及标注槽位.has(说明书.写入) === false)
          问题.push(`「${项.理论}」的标注不挂在命题提及上，不能限定节拍，限定节拍key列表须填 null`)
        let 已有节拍 = new Set(this.修复.讲述.获得节拍列表().map((节拍) => 节拍.key))
        for (let key of 限定节拍) if (已有节拍.has(key) === false) 问题.push(`不存在的节拍：${key}`)
      }
    }
    if (项.作用对象.类型 !== 说明书.作用范围)
      问题.push(`「${项.理论}」的作用范围是${说明书.作用范围}，作用对象类型须为「${说明书.作用范围}」`)
    let 引用 =
      项.作用对象.类型 === '发声者'
        ? [项.作用对象.发声者key]
        : 项.作用对象.类型 === '发声者对'
          ? [项.作用对象.说话方key, ...(项.作用对象.听话方key === null ? [] : [项.作用对象.听话方key])]
          : []
    for (let key of 引用) {
      if (this.发声者.包含(key) === false) 问题.push(`引用了不存在的发声者：${key}`)
    }
    if (
      项.作用对象.类型 === '发声者' &&
      说明书.可作用类别 !== undefined &&
      this.发声者.包含(项.作用对象.发声者key) &&
      说明书.可作用类别.includes(this.发声者.获得(项.作用对象.发声者key).类别) === false
    )
      问题.push(`「${项.理论}」只能作用于${说明书.可作用类别.join('、')}类发声者`)
    if (项.作用对象.类型 === '发声者对' && 项.作用对象.说话方key === 项.作用对象.听话方key)
      问题.push('说话方与听话方不能相同')
    let 结果 = 定义.参数Schema.safeParse(项.参数)
    if (结果.success === false)
      问题.push(
        `参数不合法：${结果.error.issues.map((问题项) => `${问题项.path.length === 0 ? '参数' : 问题项.path.join('.')} ${问题项.message}`).join('；')}`,
      )
    return 问题
  }
}

import { 候选核对Schema, type 候选核对 } from '../planning/audit-schema.js'
import { 正文候选 } from './body-candidate.js'
import type { 形式化IR } from './ir.js'

/**
 * 正文核对代表一份候选版本的逐片段审查过程，记录已核实的片段证据。
 * 它拒绝重复、遗漏和过期版本，全部片段齐备后才将完整结果交给候选。
 */
export class 正文核对 {
  private readonly 候选: 正文候选
  private readonly ir: 形式化IR
  private readonly 版本: number
  private readonly 片段key列表: readonly string[]
  private readonly 结果表 = new Map<string, 候选核对['片段核对'][number]>()
  private 已结束 = false

  public constructor(候选: 正文候选, ir: 形式化IR) {
    if (候选.获得核对状态() !== '待核对') throw new Error('只有待核对的版本才能开始核对')
    if (候选.属于话语(ir.获得话语()) === false) throw new Error('核对的 IR 与正文候选不属于同一话语计划')
    this.候选 = 候选
    this.ir = ir
    this.版本 = 候选.获得版本()
    this.片段key列表 = Object.freeze(候选.获得结构().片段列表.map((片段) => 片段.片段key))
  }
  public 获得片段key列表(): readonly string[] {
    return this.片段key列表
  }
  public 收录片段(片段key: string, 输入: 候选核对): void {
    this.校验进行中()
    let 数据 = 候选核对Schema.parse(输入)
    if (数据.版本 !== this.版本) throw new Error('核对结果与候选版本不符')
    if (this.结果表.has(片段key)) throw new Error('片段已有核对结果')
    let 结果 = 数据.片段核对[0]
    if (数据.片段核对.length !== 1 || 结果 === undefined || 结果.片段key !== 片段key)
      throw new Error('每次核对必须只返回当前片段')
    this.候选.验证片段核对(数据, this.ir, 片段key)
    this.结果表.set(片段key, structuredClone(结果))
  }
  public 完成(): void {
    this.校验进行中()
    let 片段核对 = this.片段key列表.map((key) => {
      let 结果 = this.结果表.get(key)
      if (结果 === undefined) throw new Error(`核对尚未覆盖片段 ${key}`)
      return 结果
    })
    this.候选.应用核对({ 序号: this.候选.获得序号(), 版本: this.版本, 片段核对 }, this.ir)
    this.已结束 = true
  }
  public 失败(原因: string): void {
    this.校验进行中()
    this.候选.记录核对失败(原因)
    this.已结束 = true
  }
  private 校验进行中(): void {
    if (this.已结束) throw new Error('核对过程已经结束')
    if (this.候选.获得版本() !== this.版本 || this.候选.获得核对状态() !== '待核对')
      throw new Error('核对过程的候选版本已失效')
  }
}

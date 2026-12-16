import { 候选核对Schema, type 候选核对 } from '../planning/audit-schema.js'
import { 正文结构Schema, type 正文结构 } from '../planning/realization-schema.js'
import type { 话语计划 } from './discourse-plan.js'
import type { 形式化IR } from './ir.js'

export type 核对状态 = '待核对' | '通过' | '违规' | '未确定'
export type 正文版本记录 = { 版本: number; 结构: 正文结构; 核对状态: 核对状态; 核对: 候选核对 | null; 问题: string[] }

/** 正文候选是一份可修订的完整作品，保存片段、版本和独立核对证据，并维护交付前的事实约束。 */
export class 正文候选 {
  private readonly 序号: number
  private readonly 话语: 话语计划
  private readonly 题目类型: 'article' | 'rewrite' | 'dialogue'
  private readonly 历史: 正文版本记录[] = []
  private 当前: 正文版本记录

  public constructor(输入: {
    序号: number
    结构: 正文结构
    话语: 话语计划
    题目类型: 'article' | 'rewrite' | 'dialogue'
  }) {
    if (Number.isSafeInteger(输入.序号) === false || 输入.序号 < 1) throw new Error('候选序号无效')
    this.序号 = 输入.序号
    this.话语 = 输入.话语
    this.题目类型 = 输入.题目类型
    this.当前 = this.构造版本(输入.结构, 1)
  }
  public 获得序号(): number {
    return this.序号
  }
  public 获得版本(): number {
    return this.当前.版本
  }
  public 获得题目类型(): 'article' | 'rewrite' | 'dialogue' {
    return this.题目类型
  }
  public 获得核对状态(): 核对状态 {
    return this.当前.核对状态
  }
  public 属于话语(话语: 话语计划): boolean {
    return this.话语 === 话语
  }
  public 获得结构(): 正文结构 {
    return structuredClone(this.当前.结构)
  }
  public 获得正文(): string {
    let 正文 = this.当前.结构.片段列表.map((片段) => 片段.正文).join('\n\n')
    return this.题目类型 === 'dialogue' ? 正文 : `${this.当前.结构.标题}\n\n${正文}`
  }
  public 导出快照(): { 序号: number; 当前: 正文版本记录; 历史: 正文版本记录[] } {
    return structuredClone({ 序号: this.序号, 当前: this.当前, 历史: this.历史 })
  }
  public 修订(结构: 正文结构): void {
    let 新版本 = this.构造版本(结构, this.当前.版本 + 1)
    this.历史.push(structuredClone(this.当前))
    this.当前 = 新版本
  }
  public 验证核对(输入: 候选核对, ir: 形式化IR): void {
    this.计算核对(输入, ir)
  }
  public 应用核对(输入: 候选核对, ir: 形式化IR): void {
    this.当前 = this.计算核对(输入, ir)
  }
  public 验证片段核对(输入: 候选核对, ir: 形式化IR, 片段key: string): void {
    this.计算核对(输入, ir, 片段key)
  }
  public 记录核对失败(原因: string): void {
    if (this.当前.核对状态 !== '待核对') throw new Error('当前版本已有核对结果')
    if (原因.trim() === '') throw new Error('核对失败必须说明原因')
    this.当前 = { ...this.当前, 核对状态: '未确定', 问题: [原因] }
  }
  private 计算核对(输入: 候选核对, ir: 形式化IR, 仅核对片段?: string): 正文版本记录 {
    if (this.当前.核对状态 !== '待核对') throw new Error('当前版本已有核对结果，重新核对前必须修订')
    let 核对 = 候选核对Schema.parse(输入)
    if (this.属于话语(ir.获得话语()) === false) throw new Error('核对的 IR 与正文候选不属于同一话语计划')
    if (核对.序号 !== this.序号 || 核对.版本 !== this.当前.版本) throw new Error('核对结果与候选版本不符')
    let 片段们 = this.当前.结构.片段列表.filter((片段) => 仅核对片段 === undefined || 片段.片段key === 仅核对片段)
    if (片段们.length === 0) throw new Error('核对片段不存在')
    let 片段表 = new Map(片段们.map((片段) => [片段.片段key, 片段]))
    let 已核对 = new Set<string>()
    let 问题: string[] = []
    let 未确定 = false
    let 已覆盖提及 = new Set<string>()
    for (let 项 of 核对.片段核对) {
      let 片段 = 片段表.get(项.片段key)
      if (片段 === undefined || 已核对.has(项.片段key)) throw new Error('核对包含未知或重复片段')
      已核对.add(项.片段key)
      let 已覆盖字符 = new Set<number>()
      let 主线断言: Array<{ 提及: ReturnType<话语计划['获得提及']>; 起始: number; 结束: number }> = []
      for (let 断言 of 项.断言) {
        let 证据 = 断言.证据
        if (
          证据.结束 > 片段.正文.length ||
          证据.结束 <= 证据.起始 ||
          片段.正文.slice(证据.起始, 证据.结束) !== 证据.原文
        )
          throw new Error('核对证据与正文不符')
        for (let i = 证据.起始; i < 证据.结束; i++) 已覆盖字符.add(i)
        if (断言.提及key !== null && 断言.类型 !== '修辞细节') 已覆盖提及.add(断言.提及key)
        if (断言.类型 === '无法判断' || 断言.结论 === '未确定') {
          未确定 = true
          continue
        }
        if (断言.类型 === '修辞细节') {
          if (断言.结论 !== '一致') 问题.push(断言.说明)
          continue
        }
        if (断言.结论 !== '一致') {
          问题.push(断言.说明)
          continue
        }
        if (断言.提及key === null) {
          问题.push('叙事事实缺少对应提及')
          continue
        }
        let 提及 = this.话语.获得提及(断言.提及key)
        if (this.话语.获得所属片段(提及).key !== 项.片段key) {
          问题.push('事实引用了其他片段的提及')
          continue
        }
        if (this.话语.是局部回望(提及) === false) 主线断言.push({ 提及, 起始: 证据.起始, 结束: 证据.结束 })
        if (断言.呈现阶段 !== 提及.呈现阶段) 问题.push('事件呈现阶段发生变化')
        let 语义 = ir.获得内容().获得命题语义(提及.命题)
        let 参照 = this.话语.获得提及时间参照(提及)
        if (断言.时间范围key !== 参照.时间范围.key || 断言.时体 !== 提及.时体) 问题.push('事实时间与提及参照不符')
        if (JSON.stringify(断言.算子) !== JSON.stringify(提及.命题.算子)) 问题.push('事实算子辖域发生变化')
        if (断言.谓词 !== 语义.谓词) 问题.push('归一后的事实谓词与内容不符')
        let 角色集合 = new Set<string>()
        for (let 论元 of 断言.论元) {
          if (角色集合.has(论元.角色) || 语义.论元表[论元.角色]?.key !== 论元.实体key) 问题.push('事实参与者或处所不符')
          角色集合.add(论元.角色)
        }
        for (let 角色 of Object.keys(语义.论元表)) if (角色集合.has(角色) === false) 问题.push('核对遗漏核心题元')
      }
      for (let 先 of 主线断言) {
        for (let 后 of 主线断言) {
          let 先事件 = ir.获得内容().获得命题事件(先.提及.命题)
          let 后事件 = ir.获得内容().获得命题事件(后.提及.命题)
          if (先.结束 > 后.起始) {
            if (
              先.起始 < 后.结束 &&
              先事件 !== null &&
              后事件 !== null &&
              (ir.获得内容().事件先于(先事件, 后事件) || ir.获得内容().事件先于(后事件, 先事件))
            )
              未确定 = true
            continue
          }
          if (先事件 !== null && 后事件 !== null && ir.获得内容().事件先于(后事件, 先事件))
            问题.push('正文证据顺序违背事件先后')
        }
      }
      for (let i = 0; i < 片段.正文.length; i++) {
        if (/\s/u.test(片段.正文.charAt(i)) === false && 已覆盖字符.has(i) === false)
          throw new Error('核对证据没有覆盖完整片段正文')
      }
    }
    for (let 提及 of this.话语.获得提及列表()) {
      if (片段表.has(this.话语.获得所属片段(提及).key) === false) continue
      if (ir.获得提及注解(提及).信息裁剪?.保留该提及 !== false && 已覆盖提及.has(提及.key) === false)
        throw new Error(`核对遗漏保留的提及 ${提及.key}`)
    }
    if (已核对.size !== 片段表.size) throw new Error('核对没有覆盖所有正文片段')
    return { ...this.当前, 核对, 问题, 核对状态: 问题.length > 0 ? '违规' : 未确定 ? '未确定' : '通过' }
  }
  private 构造版本(输入: 正文结构, 版本: number): 正文版本记录 {
    let 结构 = 正文结构Schema.parse(输入)
    let 预期 = this.话语.获得片段列表().map((片段) => 片段.key)
    if (JSON.stringify(结构.片段列表.map((片段) => 片段.片段key)) !== JSON.stringify(预期))
      throw new Error('正文片段必须按话语计划完整排列')
    return { 版本, 结构, 核对状态: '待核对', 核对: null, 问题: [] }
  }
}

import { 语言形式生成目标, 语言形式透镜, type 语言形式契合度结果 } from '@lsby/lens-box-language-form-lens'
import type { z } from 'zod'
import { 统计正文字数 } from '../../../../../questions/question.js'
import { 正文候选, type 核对状态, type 正文版本记录 } from '../domain/body-candidate.js'
import type { 形式化IR } from '../domain/ir.js'
import { 批量正文核对Schema } from '../planning/audit-schema.js'

type 篇幅要求 = { 最小字数: number; 最大字数: number } | null
export type 候选评估详情 = {
  序号: number
  版本: number
  正文: string
  字数: number
  总分: number
  综合分: number
  命中项: string[]
  偏离项: string[]
  实测指标: 语言形式契合度结果['实测指标']
  合格: boolean
  核对状态: 核对状态
  核对: 正文版本记录
  历史: 正文版本记录[]
}

/** 生成候选集管理同一目标的正文，先检查独立核对与篇幅，再在可交付作品之间比较形式分。 */
export class 生成候选集 {
  private readonly 形式透镜 = new 语言形式透镜()
  private readonly 候选表 = new Map<number, 正文候选>()
  private readonly 形式目标: 语言形式生成目标
  private readonly 篇幅: 篇幅要求
  private readonly 句长: [number, number]

  public constructor(目标: 语言形式生成目标, 篇幅: 篇幅要求, 句长: [number, number]) {
    if (句长.some((值) => Number.isSafeInteger(值) === false || 值 < 1) || 句长[0] > 句长[1])
      throw new Error('典型句长区间无效')
    if (
      篇幅 !== null &&
      (Number.isSafeInteger(篇幅.最小字数) === false ||
        Number.isSafeInteger(篇幅.最大字数) === false ||
        篇幅.最小字数 < 1 ||
        篇幅.最小字数 > 篇幅.最大字数)
    )
      throw new Error('候选篇幅区间无效')
    this.形式目标 = new 语言形式生成目标(目标.导出快照())
    this.篇幅 = 篇幅 === null ? null : { ...篇幅 }
    this.句长 = [...句长]
  }
  public 收录(候选: 正文候选): void {
    if (this.候选表.has(候选.获得序号())) throw new Error('候选序号重复')
    this.候选表.set(候选.获得序号(), 候选)
  }
  public 获得候选列表(): readonly 正文候选[] {
    return Object.freeze([...this.候选表.values()])
  }
  public 获得待修复列表(): readonly 正文候选[] {
    return this.获得候选列表().filter((候选) => this.评估候选(候选).合格 === false)
  }
  public 应用批量核对(
    输入: z.infer<typeof 批量正文核对Schema>,
    ir: 形式化IR,
    待核对: readonly 正文候选[] = this.获得候选列表(),
  ): void {
    let 数据 = 批量正文核对Schema.parse(输入)
    let 已核对 = new Set<number>()
    for (let 项 of 数据.候选核对) {
      let 候选 = this.候选表.get(项.序号)
      if (候选 === undefined || 待核对.includes(候选) === false || 已核对.has(项.序号))
        throw new Error('核对候选未知或重复')
      候选.验证核对(项, ir)
      已核对.add(项.序号)
    }
    if (已核对.size !== 待核对.length) throw new Error('核对没有覆盖全部候选')
    for (let 项 of 数据.候选核对) {
      let 候选 = this.候选表.get(项.序号)
      if (候选 === undefined) throw new Error('候选不存在')
      候选.应用核对(项, ir)
    }
  }
  public 获得最佳候选(): 候选评估详情 {
    let 最佳: 候选评估详情 | undefined
    for (let 候选 of this.获得候选列表()) {
      let 项 = this.评估候选(候选)
      if (项.合格 && (最佳 === undefined || 项.综合分 > 最佳.综合分)) 最佳 = 项
    }
    if (最佳 === undefined) throw new Error('没有忠实且篇幅合格的正文候选')
    return 最佳
  }
  public 导出评估(): 候选评估详情[] {
    return this.获得候选列表().map((候选) => this.评估候选(候选))
  }
  private 评估候选(候选: 正文候选): 候选评估详情 {
    let 正文 = 候选.获得正文()
    let 评估 = this.形式透镜.同步评估文本(正文, this.形式目标)
    let 字数 = 统计正文字数(正文, 候选.获得题目类型())
    let 快照 = 候选.导出快照()
    return {
      序号: 候选.获得序号(),
      版本: 候选.获得版本(),
      正文,
      字数,
      总分: 评估.总分,
      综合分: this.计算综合分(评估, 字数, this.篇幅, this.句长),
      命中项: [...评估.命中项],
      偏离项: [...评估.偏离项],
      实测指标: structuredClone(评估.实测指标),
      合格:
        候选.获得核对状态() === '通过' &&
        (this.篇幅 === null || (字数 >= this.篇幅.最小字数 && 字数 <= this.篇幅.最大字数)),
      核对状态: 候选.获得核对状态(),
      核对: 快照.当前,
      历史: 快照.历史,
    }
  }
  private 计算综合分(
    评估: 语言形式契合度结果,
    字数: number,
    字数要求: { 最小字数: number; 最大字数: number } | null,
    句长区间: [number, number],
  ): number {
    let 综合分 = 评估.总分
    if (字数要求 !== null) {
      let 中点 = (字数要求.最小字数 + 字数要求.最大字数) / 2
      if (字数 >= 字数要求.最小字数 && 字数 <= 字数要求.最大字数) {
        let 偏离比例 = Math.abs(字数 - 中点) / Math.max(1, 字数要求.最大字数 - 字数要求.最小字数)
        综合分 += 2 - 偏离比例 * 0.4
      } else if (字数 < 字数要求.最小字数) {
        综合分 -= (字数要求.最小字数 - 字数) / Math.max(1, 字数要求.最小字数)
      } else {
        综合分 -= (字数 - 字数要求.最大字数) / Math.max(1, 字数要求.最大字数)
      }
    }
    let 实测句长 = 评估.实测指标.平均句长
    if (实测句长 >= 句长区间[0] && 实测句长 <= 句长区间[1]) {
      综合分 += 0.5
    } else {
      let 越界距离 = 实测句长 < 句长区间[0] ? 句长区间[0] - 实测句长 : 实测句长 - 句长区间[1]
      综合分 -= Math.min(0.5, 越界距离 * 0.05)
    }
    return Number(综合分.toFixed(4))
  }
}

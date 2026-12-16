import { 语言形式生成目标, 语言形式透镜, type 语言形式契合度结果 } from '@lsby/lens-box-language-form-lens'
import type { 候选评估详情 } from '../runtime/debug-types.js'

type 篇幅要求 = { 最小字数: number; 最大字数: number } | null

/**
 * 生成候选集收集同一生成目标下的正文，并维护形式与篇幅评估及最佳候选。
 * 它保存候选身份，提供独立的评估记录，拒绝从空集合中交付正文。
 */
export class 生成候选集 {
  private readonly 形式透镜 = new 语言形式透镜()
  private readonly 评估列表: 候选评估详情[] = []
  private readonly 形式目标: 语言形式生成目标
  private readonly 篇幅: 篇幅要求
  private readonly 句长: [number, number]

  public constructor(目标: 语言形式生成目标, 篇幅: 篇幅要求, 句长: [number, number]) {
    if (句长.some((值) => Number.isSafeInteger(值) === false || 值 < 1) || 句长[0] > 句长[1]) {
      throw new Error('典型句长区间无效')
    }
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

  public 收录(正文: string, 序号: number): void {
    if (正文.trim().length === 0) throw new Error(`候选 ${序号} 为空`)
    if (Number.isSafeInteger(序号) === false || 序号 < 1 || this.评估列表.some((项) => 项.序号 === 序号))
      throw new Error(`候选序号无效或重复：${序号}`)
    let 评估 = this.形式透镜.同步评估文本(正文, this.形式目标)
    let 字数 = [...正文].length
    this.评估列表.push({
      序号,
      正文,
      字数,
      总分: 评估.总分,
      综合分: this.计算综合分(评估, 字数, this.篇幅, this.句长),
      命中项: [...评估.命中项],
      偏离项: [...评估.偏离项],
      实测指标: structuredClone(评估.实测指标),
    })
  }

  public 获得最佳候选(): 候选评估详情 {
    let 最佳: 候选评估详情 | undefined
    for (let 项 of this.评估列表) {
      if (最佳 === undefined || 项.综合分 > 最佳.综合分) 最佳 = 项
    }
    if (最佳 === undefined) throw new Error('候选集为空，无法交付正文')
    return structuredClone(最佳)
  }

  public 导出评估(): 候选评估详情[] {
    return structuredClone(this.评估列表)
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

import { 语言形式透镜, type 形式频率表, type 语言形式篇章快照 } from '@lsby/lens-box-language-form-lens'
import { 参考实现, type 参考输入 } from '../../../base/prompt-based.js'
import { 随机抽句实现, type 随机抽句配置 } from '../random-sentences/index.js'

export type 随机抽句形式透镜配置 = 随机抽句配置

function 格式化频率项(表: 形式频率表, 上限: number): string {
  let 选中 = 表.项目.slice(0, 上限)
  if (选中.length === 0) return '无'
  return 选中.map((项) => `${项.项.join('+')}(${项.次数}次, ${(项.频率 * 100).toFixed(1)}%)`).join('、')
}

function 格式化句长概况(快照: 语言形式篇章快照): string {
  let 长度列表 = 快照.句长节奏.map((项) => 项.长度)
  let 总长 = 长度列表.reduce((累计, 当前) => 累计 + 当前, 0)
  let 平均长 = 长度列表.length > 0 ? (总长 / 长度列表.length).toFixed(1) : '0'
  let 最短 = Math.min(...长度列表)
  let 最长 = Math.max(...长度列表)
  let 节奏样本 = 长度列表.slice(0, 15).join(' / ')
  return `共 ${长度列表.length} 句，非空白字数 ${快照.统计.非空白字符数}，平均句长 ${平均长} 字（最短 ${最短} / 最长 ${最长}），前 ${Math.min(15, 长度列表.length)} 句字数节奏：[${节奏样本}]`
}

function 格式化透镜分析(快照: 语言形式篇章快照): string {
  let 行列表 = [
    '语言形式透镜分析（基于上方参考句子的同步形式统计）：',
    `- 句段节奏：${格式化句长概况(快照)}`,
    `- 句长分布：${格式化频率项(快照.统计.句长分布, 6)}`,
    `- 高频虚词：${格式化频率项(快照.统计.虚词词项, 8)}`,
    `- 高频词频：${格式化频率项(快照.统计.词频, 8)}`,
    `- 标点偏好：${格式化频率项(快照.统计.标点分布, 8)}`,
    `- 相邻词搭配：${格式化频率项(快照.统计.相邻词搭配, 6)}`,
    `- 词性短序列：${格式化频率项(快照.统计.词性短序列, 6)}`,
  ]
  return 行列表.join('\n')
}

/**
 * Lens Random Sentences（语言形式透镜增强的随机抽句方案）
 *
 * 方案思路：
 * 与随机抽句使用完全相同的抽取规则与随机种子捞取参考原句，
 * 随后将抽取到的原句文本传入语言形式透镜进行同步形式分析，
 * 把原句与透镜提炼的句长节奏、虚词倾向、标点偏好及搭配模式一并作为参考返回，
 * 用于对比“仅给原句”与“原句 + 透镜分析”的仿写效果差异。
 */
export class 随机抽句形式透镜实现 extends 参考实现 {
  public override readonly 名称 = 'random-form-lens'
  public override readonly 说明 = '随机抽取若干原句，并附带语言形式透镜的形式统计分析作为风格参考。'
  public readonly 配置: 随机抽句形式透镜配置
  private readonly 随机实现: 随机抽句实现
  private readonly 透镜: 语言形式透镜

  public constructor(配置: 随机抽句形式透镜配置) {
    super()
    this.随机实现 = new 随机抽句实现(配置)
    this.配置 = this.随机实现.配置
    this.透镜 = new 语言形式透镜({ 词性序列长度: 3, 每项例证上限: 2 })
  }

  public override 获取参考文本(输入: 参考输入): string {
    let 原句文本 = this.随机实现.获取参考文本(输入)
    let 快照 = this.透镜.同步剖析文章({ 文本: 原句文本 }).导出快照()
    let 分析文本 = 格式化透镜分析(快照)
    return `${原句文本}\n\n---\n\n${分析文本}`
  }
}

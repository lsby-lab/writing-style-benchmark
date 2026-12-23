import { 语言形式透镜, type 形式频率表, type 语言形式篇章快照 } from '@lsby/lens-box-language-form-lens'
import { 语义学透镜, type 语义篇章 } from '@lsby/lens-box-semantics-lens'
import { 参考实现, type 参考输入 } from '../../../base/prompt-based.js'
import { 随机抽句实现, type 随机抽句配置 } from '../random-sentences/index.js'

export type 随机抽句本地透镜配置 = 随机抽句配置

function 格式化频率项(表: 形式频率表, 上限: number): string {
  let 选中 = 表.项目.slice(0, 上限)
  if (选中.length === 0) return '无'
  return 选中.map((项) => `${项.项.join('+')}(${项.次数}次, ${(项.频率 * 100).toFixed(1)}%)`).join('、')
}

function 格式化语言形式(快照: 语言形式篇章快照): string {
  let 长度列表 = 快照.句长节奏.map((项) => 项.长度)
  let 总长 = 长度列表.reduce((累计, 当前) => 累计 + 当前, 0)
  let 平均长 = 长度列表.length > 0 ? (总长 / 长度列表.length).toFixed(1) : '0'
  let 最短 = Math.min(...长度列表)
  let 最长 = Math.max(...长度列表)
  return [
    '1. 【语言形式透镜】',
    `- 句段节奏：共 ${长度列表.length} 句，非空白字数 ${快照.统计.非空白字符数}，平均句长 ${平均长} 字（最短 ${最短} / 最长 ${最长}）`,
    `- 高频虚词：${格式化频率项(快照.统计.虚词词项, 8)}`,
    `- 标点偏好：${格式化频率项(快照.统计.标点分布, 8)}`,
    `- 相邻词搭配：${格式化频率项(快照.统计.相邻词搭配, 6)}`,
  ].join('\n')
}

function 格式化语义学(篇章: 语义篇章): string {
  let 核心概念 = 篇章.获取核心概念(8)
  let 概念列表 = 核心概念.map((项) => `${项.词}(${项.权重.toFixed(2)})`).join('、')
  let 概念簇 = 篇章.获得概念共现图().识别概念簇(2)
  let 簇文本 =
    概念簇.length > 0
      ? 概念簇
          .slice(0, 3)
          .map((簇) => `[${簇.slice(0, 4).join(' / ')}]`)
          .join('；')
      : '无显著概念簇'
  let 转折点 = 篇章.定位语义转折点(0.03)
  return [
    '2. 【语义学透镜】',
    `- 核心概念：${概念列表.length > 0 ? 概念列表 : '无'}`,
    `- 概念簇：${簇文本}`,
    `- 语义结构：平均信息密度 ${篇章.评估平均信息密度().toFixed(3)}，平均连贯度 ${篇章.评估平均连贯度().toFixed(3)}，主题收敛度 ${篇章.评估主题收敛度().toFixed(3)}，语义转折点数 ${转折点.length}`,
  ].join('\n')
}

/**
 * Local Lenses Random Sentences（纯本地双透镜增强的随机抽句方案）
 *
 * 方案思路：
 * 与随机抽句使用完全相同的抽取规则与随机种子捞取参考原句，
 * 并仅联合不依赖大模型的语言形式透镜与语义学透镜进行同步分析，
 * 用于在消融实验中剥离对比“纯本地形式+语义透镜”与“额外加入AI心理透镜”的效果差异。
 */
export class 随机抽句本地透镜实现 extends 参考实现 {
  public override readonly 名称 = 'random-local-lenses'
  public override readonly 说明 = '随机抽取若干原句，并联合语言形式与语义学两个纯本地透镜进行分析（不调用AI）。'
  public readonly 配置: 随机抽句本地透镜配置
  private readonly 随机实现: 随机抽句实现
  private readonly 语言形式: 语言形式透镜
  private readonly 语义学: 语义学透镜

  public constructor(配置: 随机抽句本地透镜配置) {
    super()
    this.随机实现 = new 随机抽句实现(配置)
    this.配置 = this.随机实现.配置
    this.语言形式 = new 语言形式透镜({ 词性序列长度: 3, 每项例证上限: 2 })
    this.语义学 = new 语义学透镜()
  }

  public override 获取参考文本(输入: 参考输入): string {
    let 原句文本 = this.随机实现.获取参考文本(输入)
    let 语言形式快照 = this.语言形式.同步剖析文章({ 文本: 原句文本 }).导出快照()
    let 语义篇章结果 = this.语义学.同步剖析文章({ 文本: 原句文本 })
    let 报告 = [
      '纯本地双透镜风格分析（基于上方参考句子的同步观察）：',
      格式化语言形式(语言形式快照),
      格式化语义学(语义篇章结果),
    ].join('\n\n')
    return `${原句文本}\n\n---\n\n${报告}`
  }
}

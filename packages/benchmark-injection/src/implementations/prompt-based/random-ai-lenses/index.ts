import { 语言形式透镜, type 形式频率表, type 语言形式篇章快照 } from '@lsby/lens-box-language-form-lens'
import { 心理学文风透镜, type 心理学文风样本快照 } from '@lsby/lens-box-psychology-style-lens'
import { 语义学透镜, type 语义篇章 } from '@lsby/lens-box-semantics-lens'
import OpenAI from 'openai'
import { z } from 'zod'
import { 参考实现, type 参考输入 } from '../../../base/prompt-based.js'
import { 随机抽句实现, type 随机抽句配置 } from '../random-sentences/index.js'

export type 随机抽句AI透镜模型配置 = {
  地址: string
  密钥: string
  模型: string
  是否支持函数调用?: boolean | undefined
}

export type 随机抽句AI透镜配置 = 随机抽句配置 & { 分析模型?: 随机抽句AI透镜模型配置 | undefined }

let 模型配置格式 = z.object({
  地址: z.string().trim().min(1),
  密钥: z.string(),
  模型: z.string().trim().min(1),
  是否支持函数调用: z.boolean().optional(),
})

let 默认分析模型: 随机抽句AI透镜模型配置 = {
  地址: 'http://127.0.0.1:11434/v1',
  密钥: 'ollama',
  模型: 'gpt-oss-20b',
  是否支持函数调用: true,
}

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

function 格式化心理学(快照: 心理学文风样本快照): string {
  return [
    '3. 【心理学文风透镜】',
    `- 人物性格：主导特质[${快照.人物性格.主导特质.join('、')}]；情绪基调：${快照.人物性格.情绪基调}`,
    `- 表达与防御：表达动机「${快照.人物性格.表达动机}」；互动姿态：${快照.人物性格.防御或互动姿态}`,
    `- 对话场景：${快照.对话场景.场景类型}（社交距离：${快照.对话场景.社交距离}，权力位阶：${快照.对话场景.权力位阶}，气氛张力：${快照.对话场景.气氛张力}）`,
  ].join('\n')
}

/**
 * Multi-Lens Random Sentences（多透镜联合增强的随机抽句方案）
 *
 * 方案思路：
 * 使用与随机抽句完全一致的规则抽取参考原句，
 * 并联合语言形式透镜、语义学透镜与心理学文风透镜，
 * 将纯本地形式/语义统计与本地大模型提取的心理姿态合并为综合风格画像返回。
 */
export class 随机抽句AI透镜实现 extends 参考实现 {
  public override readonly 名称 = 'random-ai-lenses'
  public override readonly 说明 = '随机抽取若干原句，并联合语言形式、语义学与心理学三大透镜进行多视角分析（含AI）。'
  public readonly 配置: 随机抽句AI透镜配置
  private readonly 随机实现: 随机抽句实现
  private readonly 语言形式: 语言形式透镜
  private readonly 语义学: 语义学透镜
  private readonly 心理学: 心理学文风透镜

  public constructor(配置: 随机抽句AI透镜配置) {
    super()
    let { 分析模型, ...抽句配置 } = 配置
    this.随机实现 = new 随机抽句实现(抽句配置)
    let 已解析模型 = 模型配置格式.parse(分析模型 ?? 默认分析模型)
    this.配置 = { ...this.随机实现.配置, 分析模型: 已解析模型 }

    let 客户端 = new OpenAI({ apiKey: 已解析模型.密钥, baseURL: 已解析模型.地址 })
    // pnpm 在两个仓库下因 zod 版本不同产生了两份 openai@4.104.0 物理路径，运行时结构完全一致
    let 心理客户端 = 客户端 as unknown as ConstructorParameters<typeof 心理学文风透镜>[0]['openai客户端']

    this.语言形式 = new 语言形式透镜({ 词性序列长度: 3, 每项例证上限: 2 })
    this.语义学 = new 语义学透镜()
    this.心理学 = new 心理学文风透镜({
      openai客户端: 心理客户端,
      模型名称: 已解析模型.模型,
      是否支持函数调用: 已解析模型.是否支持函数调用 ?? true,
    })
  }

  public override async 获取参考文本(输入: 参考输入): Promise<string> {
    let 原句文本 = this.随机实现.获取参考文本(输入)
    let 语言形式快照 = this.语言形式.同步剖析文章({ 文本: 原句文本 }).导出快照()
    let 语义篇章结果 = this.语义学.同步剖析文章({ 文本: 原句文本 })

    let 心理样本 = await this.心理学.观察({
      文本: 原句文本,
      上下文提示: '从同一位作者多篇文章中随机抽取的若干代表性句子集合',
    })

    let 报告 = [
      '多透镜联合风格分析（基于上方参考句子的多视角观察）：',
      格式化语言形式(语言形式快照),
      格式化语义学(语义篇章结果),
      格式化心理学(心理样本.导出快照()),
    ].join('\n\n')

    return `${原句文本}\n\n---\n\n${报告}`
  }
}

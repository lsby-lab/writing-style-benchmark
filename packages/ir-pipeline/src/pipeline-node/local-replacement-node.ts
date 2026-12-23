import { z } from 'zod'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'

export let 局部替换参数Schema = z.object({}).strict()

export type 局部替换参数 = z.infer<typeof 局部替换参数Schema>

let 引文Schema = z.string().min(1)

let 替换列表Schema = z
  .array(
    z
      .object({
        原句: 引文Schema.describe('从稿件中逐字抄出的一段，在稿件中只能出现一次'),
        改为: z.string().describe('替换后的文字；要在某处插入内容时，抄下相邻原句并连同新内容一起写；删除时填空字符串'),
      })
      .strict(),
  )
  .min(1)

let 已知稿件输出Schema = z.object({ 替换列表: 替换列表Schema }).strict()

let 未知稿件输出Schema = z
  .object({
    稿件开头: 引文Schema.describe('从用户的话中逐字抄出稿件最开头的一段，用来定位稿件从哪里开始'),
    稿件结尾: 引文Schema.describe('从用户的话中逐字抄出稿件最末尾的一段，用来定位稿件到哪里结束'),
    替换列表: 替换列表Schema,
  })
  .strict()

/**
 * 局部替换节点在现成稿件上只替换指定的句子，其余文字由程序原样保留。
 * 里面保存了模型调用器；模型只给出替换清单，不重新输出全文。
 * 可以通过它按用户意见修改稿件，并保证没有点名的句子一字不动。
 */
export class 局部替换节点 extends 流水线节点<局部替换参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '局部替换',
    依据: '文本编辑的查找替换：只描述差异，其余部分由程序保证不变',
    解决的问题: '在现成稿件上替换、插入或删除若干句子，没有改到的文字保证一字不动',
    适用情形: '已有现成稿件，要动的只是其中少数几处，其余必须保持原样；改动遍布全文时不适用',
    输入: { 形态: '自然语言' },
    输出: { 形态: '自然语言' },
  }
  public override readonly 最多修复次数 = 0
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(局部替换参数Schema, 原始参数)
    this.模型 = this.包装模型(模型)
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    let 全文 = this.要求自然语言(输入)
    let 稿件 = 输入.形态 === '自然语言' ? 输入.稿件 : undefined
    let 输出Schema =
      稿件 === undefined
        ? 未知稿件输出Schema.transform((数据) =>
            this.应用替换(this.截取稿件(全文, 数据.稿件开头, 数据.稿件结尾), 数据.替换列表),
          )
        : 已知稿件输出Schema.transform((数据) => this.应用替换(稿件, 数据.替换列表))

    let 文本 = await this.模型.调用JSON(
      '局部替换',
      '你是改稿编辑。只处理用户点到的地方，以及为了前后接得上而必须跟着改的句子。',
      [
        全文,
        '',
        '动笔前先弄清要改的每句话是谁对谁说、谁主动找的谁、说话时已经知道什么，新句子须与此相符。',
        '请列出要替换的句子。改完后逐句检查前后的应答是否仍然接得上，接不上的一并列入替换。',
        `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(稿件 === undefined ? 未知稿件输出Schema : 已知稿件输出Schema))}`,
      ].join('\n'),
      输出Schema,
    )
    return { 形态: '自然语言', 文本 }
  }

  protected override 检查(_输入: 节点输入, 产出: 节点产出): readonly string[] {
    return 产出.形态 === '自然语言' && 产出.文本.trim() !== '' ? [] : ['替换后的稿件为空']
  }

  protected override async 修复(输入: 节点输入): Promise<节点产出> {
    return this.实现(输入)
  }

  private 截取稿件(全文: string, 开头: string, 结尾: string): string {
    let 起 = this.定位唯一(全文, 开头, '稿件开头')
    let 止 = this.定位唯一(全文, 结尾, '稿件结尾') + 结尾.length
    if (止 < 起 + 开头.length) throw new Error('稿件结尾出现在稿件开头之前')
    return 全文.slice(起, 止)
  }

  private 应用替换(稿件: string, 替换列表: z.infer<typeof 替换列表Schema>): string {
    let 位置们 = 替换列表
      .map((项) => ({ ...项, 起: this.定位唯一(稿件, 项.原句, '原句') }))
      .sort((甲, 乙) => 甲.起 - 乙.起)
    let 结果 = ''
    let 已处理到 = 0
    for (let 项 of 位置们) {
      if (项.起 < 已处理到) throw new Error(`原句「${项.原句}」与另一条替换重叠，请合并成一条`)
      结果 += 稿件.slice(已处理到, 项.起) + 项.改为
      已处理到 = 项.起 + 项.原句.length
    }
    结果 += 稿件.slice(已处理到)
    if (结果 === 稿件) throw new Error('替换前后的文字完全相同，没有产生改动')
    return 结果
  }

  private 定位唯一(文本: string, 引文: string, 名目: string): number {
    let 起 = 文本.indexOf(引文)
    if (起 < 0) throw new Error(`${名目}「${引文}」在原文中找不到，须逐字照抄，包括标点与换行`)
    if (文本.indexOf(引文, 起 + 1) >= 0) throw new Error(`${名目}「${引文}」在原文中出现了多次，请连同相邻文字抄长一些`)
    return 起
  }
}

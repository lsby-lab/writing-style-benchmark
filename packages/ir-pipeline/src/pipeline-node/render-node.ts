import { z } from 'zod'
import {
  投影写作IR,
  获得命题语义,
  遍历话语树,
  type 句子节点,
  type 小句节点,
  type 序列节点,
  type 话语节点,
} from '../model/ir/ir.js'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'

export let 成文渲染参数Schema = z
  .object({ 输出标题: z.boolean(), 人物台词标注: z.enum(['行首标注名称', '不标注名称']) })
  .strict()

export type 成文渲染参数 = z.infer<typeof 成文渲染参数Schema>

let 正文输出Schema = z
  .object({
    标题: z
      .string()
      .regex(/^[^\r\n]+$/u, '标题须单行')
      .trim()
      .min(1),
    段落列表: z.array(z.string().trim().min(1)).min(1),
  })
  .strict()

/**
 * 成文渲染节点是流水线的出口节点，负责把完整的递归话语树实现为最终自然语言文章。
 * 理论基础：经典 NLG 架构中的表层实现（Surface Realization）阶段，
 * 受控读取所有语用、修辞、句法与韵律约束，输出对齐节拍结构的自然语言文本。
 * 里面保存了标题与台词格式参数，以及模型调用器。
 * 可以通过它生成结构化正文，校验段落数量与非空要求，并在偏差时自动修复。
 */
export class 成文渲染节点 extends 流水线节点<成文渲染参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '成文渲染',
    依据: '经典 NLG 架构的表层实现（Surface Realization）阶段',
    解决的问题: '依据完整中间表示的话语树与各层约束，受控生成最终的自然语言文章',
    适用情形: '流水线最后一个节点，把中间表示渲染为自然语言输出',
    输入: { 形态: '中间表示', 槽位: ['发声者们', '世界', '话语树'] },
    输出: { 形态: '自然语言' },
  }
  public override readonly 最多修复次数 = 2
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(成文渲染参数Schema, 原始参数)
    this.模型 = this.包装模型(模型)
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    return this.执行成文(输入, [])
  }

  protected override 检查(输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '自然语言') return ['产出形态必须为自然语言']
    let ir = this.要求中间表示(输入)
    if (ir.话语树 === undefined) return ['缺少话语树']
    let 期望段数 = this.提取节拍列表(ir.话语树).length
    let 正文主体 = this.参数.输出标题 ? 产出.文本.split('\n\n').slice(1) : 产出.文本.split('\n\n')
    if (正文主体.length !== 期望段数) {
      return [`产出段落数量（${String(正文主体.length)}）与话语树节拍数（${String(期望段数)}）不一致`]
    }
    return []
  }

  protected override async 修复(输入: 节点输入, _上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出> {
    return this.执行成文(输入, 问题列表)
  }

  private async 执行成文(输入: 节点输入, 修复意见: readonly string[]): Promise<节点产出> {
    let ir = 投影写作IR(this.要求中间表示(输入), '成文')
    if (ir.话语树 === undefined) throw new Error('成文渲染节点缺少话语树')
    let 节拍数 = this.提取节拍列表(ir.话语树).length

    let 提示 = [
      `任务摘要：${ir.任务摘要}`,
      `渲染参数：${JSON.stringify(this.参数)}`,
      `请严格按以下话语树的 ${String(节拍数)} 个节拍顺序逐段写成自然语言正文（段落列表长度必须为 ${String(节拍数)}）。`,
      ...this.渲染树清单(ir.话语树, '', { 当前: 0 }),
      ...(修复意见.length === 0 ? [] : [`上次成文存在问题，请修正：${修复意见.join('；')}`]),
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(正文输出Schema))}`,
    ].join('\n')

    let 结构 = await this.模型.调用JSON(
      '成文渲染',
      '你是受限表层写作者，严格依据话语树与各项标注写出自然语言正文。',
      提示,
      正文输出Schema,
    )
    let 正文 = 结构.段落列表.join('\n\n')
    return { 形态: '自然语言', 文本: this.参数.输出标题 ? `${结构.标题}\n\n${正文}` : 正文 }
  }

  private 提取节拍列表(话语树: 话语节点): readonly 序列节点[] {
    return 遍历话语树(话语树, (节点): 节点 is 序列节点 => 节点.类型 === '序列' && 节点.目标字数 !== undefined)
  }

  private 渲染小句清单(小句: 小句节点, 缩进: string): string[] {
    let 语义 = 获得命题语义(小句.命题)
    let 论元 = Object.entries(小句.论元实现表)
      .map(
        ([角色, 实现]) => `${角色}=${实现.目标词 ?? 实现.实体.概念原型}${实现.指称方式 === '省略' ? '（省略）' : ''}`,
      )
      .join(', ')
    let 谓词 = 小句.谓词实现.目标词 ?? 语义.谓词
    let 行 = [`${缩进}- 小句（${小句.叙述用途}/${小句.时体}）：${谓词}(${论元})`]
    if (小句.信息结构 !== undefined) {
      行.push(`${缩进}  信息结构=${小句.信息结构.信息包装}，焦点=${小句.信息结构.焦点类型}(${小句.信息结构.焦点落点})`)
    }
    for (let 项 of 小句.附属从句 ?? []) {
      行.push(`${缩进}  [从句:${项.关系}]`, ...this.渲染小句清单(项.从句, `${缩进}    `))
    }
    return 行
  }

  private 渲染句子清单(句子: 句子节点, 缩进: string): string[] {
    let 标注: string[] = []
    if (句子.言语行为 !== undefined) 标注.push(`行为=${JSON.stringify(句子.言语行为)}`)
    if (句子.礼貌策略 !== undefined && 句子.礼貌策略 !== null) 标注.push(`礼貌=${句子.礼貌策略.策略}`)
    if (句子.评价介入 !== undefined) 标注.push(`介入=${句子.评价介入}`)
    if (句子.韵律封装 !== undefined) {
      标注.push(
        `韵律=IU${String(句子.韵律封装.语调单位数)}/${句子.韵律封装.边界调型}/标点「${句子.韵律封装.结尾标点}」`,
      )
    }
    let 行 = [`${缩进}- 句子${标注.length === 0 ? '' : ` [${标注.join('；')}]`}`]
    if (句子.附带文本 !== undefined) 行.push(`${缩进}  附带文本：${句子.附带文本}`)
    for (let 小句 of 句子.小句列表) 行.push(...this.渲染小句清单(小句, `${缩进}  `))
    return 行
  }

  private 渲染树清单(节点: 话语节点, 缩进: string, 节拍计数: { 当前: number }): string[] {
    switch (节点.类型) {
      case '场景':
        return [`${缩进}【场景：${节点.说明}】`, ...this.渲染树清单(节点.内容, `${缩进}  `, 节拍计数)]
      case '序列':
        if (节点.目标字数 !== undefined) {
          节拍计数.当前 += 1
          return [
            `${缩进}【节拍 ${String(节拍计数.当前)}】目标字数=${节点.目标字数.join('～')}字`,
            ...节点.子节点.flatMap((子) => this.渲染树清单(子, `${缩进}  `, 节拍计数)),
          ]
        }
        return 节点.子节点.flatMap((子) => this.渲染树清单(子, 缩进, 节拍计数))
      case '互动话步':
        return [
          `${缩进}* ${节点.发声者.名称}→${节点.听话人?.名称 ?? '读者'}${节点.言语呈现 === undefined ? '' : ` [${节点.言语呈现}]`}`,
          ...this.渲染树清单(节点.内容, `${缩进}  `, 节拍计数),
        ]
      case '修辞复合':
        return [
          `${缩进}[修辞复合]`,
          ...this.渲染树清单(节点.核心, `${缩进}  `, 节拍计数),
          ...节点.卫星列表.flatMap((卫星) => [
            `${缩进}  <${卫星.关系}>`,
            ...this.渲染树清单(卫星.节点, `${缩进}    `, 节拍计数),
          ]),
        ]
      case '句子':
        return this.渲染句子清单(节点, 缩进)
    }
  }
}

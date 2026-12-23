import { z } from 'zod'
import { 更新话语树, type 信息结构, type 小句节点 } from '../model/ir/ir.js'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'
import { 建立编号表, 描述无效引用 } from '../tools/tools.js'

let 题元角色Schema = z.enum(['施事', '受事', '与事', '工具', '处所', '原因', '目标'])

export let 信息结构参数Schema = z
  .object({
    发声者名称: z.string().trim().min(1),
    焦点约束倾向: z.enum(['严格预设许可', '适度对比凸显', '强对比修辞']),
  })
  .strict()

export type 信息结构参数 = z.infer<typeof 信息结构参数Schema>

let 信息结构决策Schema = z
  .object({
    小句决策: z
      .array(
        z
          .object({
            小句编号: z.string().trim().min(1),
            焦点类型: z.enum(['平铺信息焦点', '对比纠偏焦点']),
            焦点落点: z.union([z.literal('整句'), z.literal('谓词'), 题元角色Schema]),
            预设依据: z.string().trim().min(1).nullable(),
            信息包装: z.enum(['新信息引入', '已知承接', '主题推进']),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 信息结构节点为小句规划新旧信息包装与焦点落点。
 * 理论基础：Lambrecht (1994) 信息结构理论、Rooth (1992) 替代语义与 Horn (1985) 元语否定。
 * 里面保存了目标发声者名称、焦点约束倾向参数以及模型调用器。
 * 可以通过它确定小句的主述位推进与焦点落点，并校验对比纠偏焦点必须有语境预设依据。
 */
export class 信息结构节点 extends 流水线节点<信息结构参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '信息结构',
    依据: 'Lambrecht (1994) 信息结构理论；Rooth (1992) 替代语义与 Horn (1985) 元语否定',
    解决的问题: '确定小句内部的新旧信息包装，以及焦点落在整句、谓词还是具体题元上',
    适用情形: '需要区分新旧信息、避免平铺直叙或构造对比纠偏焦点的场景',
    输入: { 形态: '中间表示', 槽位: ['发声者们', '话语树'] },
    输出: { 形态: '中间表示', 槽位: ['小句信息结构'] },
  }
  public override readonly 最多修复次数 = 2
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(信息结构参数Schema, 原始参数)
    this.模型 = this.包装模型(模型)
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    return this.规划信息结构(输入, [])
  }

  protected override 检查(_输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '中间表示') return ['产出形态必须为中间表示']
    if (产出.ir.话语树 === undefined) return ['缺少话语树']
    let 发声者 = this.查找发声者(产出.ir.发声者们, this.参数.发声者名称)
    let 目标小句 = this.收集句子小句(this.收集话步句子(this.收集发声者话步(产出.ir.话语树, 发声者)))

    let 问题: string[] = []
    for (let 小句 of 目标小句) {
      let 项 = 小句.信息结构
      if (项 === undefined) {
        问题.push('存在未标注信息结构的小句')
        continue
      }
      if (项.焦点类型 === '对比纠偏焦点' && 项.预设依据 === null) 问题.push('对比纠偏焦点必须提供预设依据')
      if (项.焦点类型 === '平铺信息焦点' && 项.预设依据 !== null) 问题.push('平铺信息焦点不得附带预设依据')
    }
    return 问题
  }

  protected override async 修复(输入: 节点输入, _上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出> {
    return this.规划信息结构(输入, 问题列表)
  }

  private async 规划信息结构(输入: 节点输入, 修复意见: readonly string[]): Promise<节点产出> {
    let ir = this.要求中间表示(输入)
    if (ir.话语树 === undefined) throw new Error('信息结构节点缺少话语树')
    let 发声者 = this.查找发声者(ir.发声者们, this.参数.发声者名称)
    let 话语树 = ir.话语树
    let 目标小句 = this.收集句子小句(this.收集话步句子(this.收集发声者话步(话语树, 发声者)))
    if (目标小句.length === 0) return { 形态: '中间表示', ir }

    let 编号表 = 建立编号表(目标小句, 'C')
    let 提示 = [
      `任务摘要：${ir.任务摘要}`,
      `发声者：${发声者.名称}（${发声者.描述}）`,
      `信息结构参数：${JSON.stringify(this.参数)}`,
      `待决策小句：${JSON.stringify(目标小句.map((小句) => ({ 小句编号: 编号表.取编号(小句), 语义摘要: this.描述小句摘要(小句), 叙述用途: 小句.叙述用途 })))}`,
      `请为每一个小句编号（${编号表.全部编号.join('、')}）设定信息包装、焦点类型与焦点落点。`,
      '注意：选择「对比纠偏焦点」时预设依据必须非空；选择「平铺信息焦点」时预设依据须为 null。',
      ...(修复意见.length === 0 ? [] : [`上次存在问题，请修正：${修复意见.join('；')}`]),
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(信息结构决策Schema))}`,
    ].join('\n')

    let 小句信息结构表 = await this.模型.调用JSON(
      '信息结构规划',
      '你是信息结构规划器（Lambrecht & Rooth）。为小句决定信息包装与焦点落点。',
      提示,
      信息结构决策Schema.transform((决策) => {
        let 小句信息结构表 = new Map<小句节点, 信息结构>()
        for (let 项 of 决策.小句决策) {
          let 小句 = 编号表.编号到节点.get(项.小句编号)
          if (小句 === undefined)
            throw new Error(描述无效引用('小句编号', 项.小句编号, '待处理的小句编号', 编号表.全部编号))
          小句信息结构表.set(
            小句,
            Object.freeze({
              焦点类型: 项.焦点类型,
              焦点落点: 项.焦点落点,
              预设依据: 项.预设依据,
              信息包装: 项.信息包装,
            }),
          )
        }
        return 小句信息结构表
      }),
    )

    let 新话语树 = 更新话语树(话语树, {
      小句: (小句, 原节点) => ({ ...小句, 信息结构: 小句信息结构表.get(原节点) ?? 小句.信息结构 }),
    })
    return { 形态: '中间表示', ir: { ...ir, 话语树: 新话语树 } }
  }
}

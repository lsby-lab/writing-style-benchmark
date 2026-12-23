import { z } from 'zod'
import { 更新话语树, type 句子节点, type 礼貌策略 } from '../model/ir/ir.js'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'
import { 建立编号表, 描述无效引用 } from '../tools/tools.js'

export let 礼貌策略参数Schema = z
  .object({
    发声者名称: z.string().trim().min(1),
    缓冲倾向: z.enum(['直白率真', '适度顾全', '委婉克制']),
    面子威胁度权重: z
      .object({ 低: z.number().min(0).max(2), 中: z.number().min(0).max(2), 高: z.number().min(0).max(2) })
      .strict(),
  })
  .strict()

export type 礼貌策略参数 = z.infer<typeof 礼貌策略参数Schema>

let 礼貌决策Schema = z
  .object({
    句子决策: z
      .array(
        z
          .object({
            句子编号: z.string().trim().min(1),
            面子威胁度: z.enum(['低', '中', '高']),
            策略: z.enum(['直接无缓冲', '正礼貌拉近', '负礼貌退让', '隐晦暗示']),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 礼貌策略节点为涉及社交面子的句子选择缓冲策略。
 * 理论基础：Brown & Levinson (1978/1987) 礼貌理论（Politeness Theory），
 * 基于面子威胁负担度（W_x = D + |P| + R_x）决定直接无缓冲、正礼貌、负礼貌或隐晦暗示。
 * 里面保存了目标发声者名称、缓冲倾向与面子威胁权重参数，以及模型调用器。
 * 可以通过它评估句子面子威胁度并校验策略覆盖完整性。
 */
export class 礼貌策略节点 extends 流水线节点<礼貌策略参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '礼貌策略',
    依据: 'Brown & Levinson (1987) 面子威胁与礼貌策略理论',
    解决的问题: '评估每句话在冒犯或强加于听话人时的面子威胁度，并选择社交缓冲策略',
    适用情形: '话语涉及请求、批评、拒绝、提醒或发声者分寸感鲜明时',
    输入: { 形态: '中间表示', 槽位: ['发声者们', '话语树'] },
    输出: { 形态: '中间表示', 槽位: ['句子礼貌'] },
  }
  public override readonly 最多修复次数 = 2
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(礼貌策略参数Schema, 原始参数)
    this.模型 = this.包装模型(模型)
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    return this.规划礼貌(输入, [])
  }

  protected override 检查(_输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '中间表示') return ['产出形态必须为中间表示']
    if (产出.ir.话语树 === undefined) return ['缺少话语树']
    let 发声者 = this.查找发声者(产出.ir.发声者们, this.参数.发声者名称)
    let 目标句子 = this.收集话步句子(this.收集发声者话步(产出.ir.话语树, 发声者))
    return 目标句子.some((句子) => 句子.礼貌策略 === undefined) ? ['存在未标注礼貌策略的句子'] : []
  }

  protected override async 修复(输入: 节点输入, _上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出> {
    return this.规划礼貌(输入, 问题列表)
  }

  private async 规划礼貌(输入: 节点输入, 修复意见: readonly string[]): Promise<节点产出> {
    let ir = this.要求中间表示(输入)
    if (ir.话语树 === undefined) throw new Error('礼貌策略节点缺少话语树')
    let 发声者 = this.查找发声者(ir.发声者们, this.参数.发声者名称)
    let 话语树 = ir.话语树
    let 目标句子 = this.收集话步句子(this.收集发声者话步(话语树, 发声者))
    if (目标句子.length === 0) return { 形态: '中间表示', ir }

    let 编号表 = 建立编号表(目标句子, 'S')
    let 提示 = [
      `任务摘要：${ir.任务摘要}`,
      `发声者：${发声者.名称}（${发声者.描述}，说话方式：${发声者.说话方式 ?? '无'}）`,
      `礼貌参数：${JSON.stringify(this.参数)}`,
      `待标注句子：${JSON.stringify(目标句子.map((句子) => ({ 句子编号: 编号表.取编号(句子), 内容摘要: this.描述句子摘要(句子) })))}`,
      `请为每一个句子编号（${编号表.全部编号.join('、')}）评估面子威胁度并选择礼貌策略。`,
      ...(修复意见.length === 0 ? [] : [`上次存在问题，请修正：${修复意见.join('；')}`]),
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(礼貌决策Schema))}`,
    ].join('\n')

    let 句子礼貌表 = await this.模型.调用JSON(
      '礼貌策略规划',
      '你是礼貌语用学家（Brown & Levinson）。为每句完整话语决定面子威胁度与缓冲策略。',
      提示,
      礼貌决策Schema.transform((决策) => {
        let 句子礼貌表 = new Map<句子节点, 礼貌策略>()
        for (let 项 of 决策.句子决策) {
          let 句子 = 编号表.编号到节点.get(项.句子编号)
          if (句子 === undefined)
            throw new Error(描述无效引用('句子编号', 项.句子编号, '待处理的句子编号', 编号表.全部编号))
          句子礼貌表.set(句子, Object.freeze({ 面子威胁度: 项.面子威胁度, 策略: 项.策略 }))
        }
        return 句子礼貌表
      }),
    )

    let 新话语树 = 更新话语树(话语树, {
      句子: (句子, 原节点) => ({ ...句子, 礼貌策略: 句子礼貌表.get(原节点) ?? 句子.礼貌策略 }),
    })
    return { 形态: '中间表示', ir: { ...ir, 话语树: 新话语树 } }
  }
}

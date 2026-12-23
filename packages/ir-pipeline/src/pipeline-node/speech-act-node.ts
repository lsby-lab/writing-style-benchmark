import { z } from 'zod'
import { 更新话语树, type 句子节点, type 言语行为 } from '../model/ir/ir.js'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'
import { 建立编号表 } from '../tools/tools.js'

let 题元角色Schema = z.enum(['施事', '受事', '与事', '工具', '处所', '原因', '目标'])

export let 言语行为参数Schema = z
  .object({
    发声者名称: z.string().trim().min(1),
    语力偏好: z.enum(['陈述为主', '夹叙夹议反问', '情绪外放感叹']),
    情绪波动幅度: z.enum(['克制平稳', '适中起伏', '强烈鲜明']),
    允许行为列表: z.array(z.enum(['断言', '质问', '祈使', '感叹', '反讽', '寒暄或应答'])).min(1),
  })
  .strict()

export type 言语行为参数 = z.infer<typeof 言语行为参数Schema>

let 言语行为决策Schema = z
  .object({
    句子决策: z
      .array(
        z
          .object({
            句子编号: z.string().trim().min(1),
            行为: z.enum(['断言', '质问', '祈使', '感叹', '反讽', '寒暄或应答']),
            情绪强度: z.number().min(0).max(1),
            针对角色: 题元角色Schema.optional(),
            情绪极性: z.enum(['正面', '负面', '惊讶']).optional(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 言语行为节点为每句完整话语赋予交际施为之力。
 * 理论基础：Austin (1962) 与 Searle (1969/1976) 言语行为理论（Speech Act Theory），
 * 区分命题内容与以言行事之力（Illocutionary Force），并工程化纳入反讽与纯寒暄行为。
 * 里面保存了目标发声者名称、语力偏好与白名单参数，以及模型调用器。
 * 可以通过它为目标发声者的每个句子标注言语行为并校验白名单合规性。
 */
export class 言语行为节点 extends 流水线节点<言语行为参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '言语行为',
    依据: 'Austin (1962) 与 Searle (1969/1976) 言语行为理论',
    解决的问题: '决定发声者说出每句话时的交际动作（断言、质问、祈使、感叹、反讽或寒暄）及语力强度',
    适用情形: '发声者的话包含追问、催促、抒情、反话或互动寒暄等丰富语力变化',
    输入: { 形态: '中间表示', 槽位: ['发声者们', '话语树'] },
    输出: { 形态: '中间表示', 槽位: ['句子行为'] },
  }
  public override readonly 最多修复次数 = 2
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(言语行为参数Schema, 原始参数)
    this.模型 = this.包装模型(模型)
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    return this.规划言语行为(输入, [])
  }

  protected override 检查(_输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '中间表示') return ['产出形态必须为中间表示']
    if (产出.ir.话语树 === undefined) return ['缺少话语树']
    let 发声者 = this.查找发声者(产出.ir.发声者们, this.参数.发声者名称)
    let 目标句子 = this.收集话步句子(this.收集发声者话步(产出.ir.话语树, 发声者))
    let 问题: string[] = []
    for (let 句子 of 目标句子) {
      let 行为 = 句子.言语行为
      if (行为 === undefined) 问题.push('存在未标注言语行为的句子')
      else if (this.参数.允许行为列表.includes(行为.行为) === false) {
        问题.push(`言语行为「${行为.行为}」不在允许列表中`)
      }
    }
    return 问题
  }

  protected override async 修复(输入: 节点输入, _上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出> {
    return this.规划言语行为(输入, 问题列表)
  }

  private async 规划言语行为(输入: 节点输入, 修复意见: readonly string[]): Promise<节点产出> {
    let ir = this.要求中间表示(输入)
    if (ir.话语树 === undefined) throw new Error('言语行为节点缺少话语树')
    let 发声者 = this.查找发声者(ir.发声者们, this.参数.发声者名称)
    let 话语树 = ir.话语树
    let 目标句子 = this.收集话步句子(this.收集发声者话步(话语树, 发声者))
    let 句子行为表 = new Map<句子节点, 言语行为>()
    if (目标句子.length === 0) return { 形态: '中间表示', ir }

    let 编号表 = 建立编号表(目标句子, 'S')
    let 提示 = [
      `任务摘要：${ir.任务摘要}`,
      `发声者：${发声者.名称}（${发声者.描述}，说话方式：${发声者.说话方式 ?? '无'}）`,
      `言语行为参数：${JSON.stringify(this.参数)}`,
      `待标注句子：${JSON.stringify(目标句子.map((句子) => ({ 句子编号: 编号表.取编号(句子), 内容摘要: this.描述句子摘要(句子) })))}`,
      `请为每一个句子编号（${编号表.全部编号.join('、')}）选择言语行为与语力强度（0～1）。`,
      ...(修复意见.length === 0 ? [] : [`上次存在问题，请修正：${修复意见.join('；')}`]),
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(言语行为决策Schema))}`,
    ].join('\n')

    await this.模型.调用JSON(
      '言语行为规划',
      '你是言语行为规划器（Austin & Searle）。为每句完整话语标注以言行事之力。',
      提示,
      言语行为决策Schema.transform((决策) => {
        for (let 项 of 决策.句子决策) {
          let 句子 = 编号表.编号到节点.get(项.句子编号)
          if (句子 === undefined) throw new Error(`未知句子编号：${项.句子编号}`)
          句子行为表.set(句子, this.转换言语行为(项))
        }
        return 句子行为表
      }),
    )

    let 新话语树 = 更新话语树(话语树, {
      句子: (句子, 原节点) => ({ ...句子, 言语行为: 句子行为表.get(原节点) ?? 句子.言语行为 }),
    })
    return { 形态: '中间表示', ir: { ...ir, 话语树: 新话语树 } }
  }

  private 转换言语行为(项: z.infer<typeof 言语行为决策Schema>['句子决策'][number]): 言语行为 {
    switch (项.行为) {
      case '断言':
        return Object.freeze({ 行为: '断言', 确定度: 项.情绪强度 })
      case '质问':
        return Object.freeze({ 行为: '质问', 针对角色: 项.针对角色, 挑衅度: 项.情绪强度 })
      case '祈使':
        return Object.freeze({ 行为: '祈使', 强迫度: 项.情绪强度 })
      case '感叹':
        return Object.freeze({ 行为: '感叹', 情绪极性: 项.情绪极性 ?? '惊讶' })
      case '反讽':
        return Object.freeze({ 行为: '反讽', 字面反转: true })
      case '寒暄或应答':
        return Object.freeze({ 行为: '寒暄或应答' })
    }
  }
}

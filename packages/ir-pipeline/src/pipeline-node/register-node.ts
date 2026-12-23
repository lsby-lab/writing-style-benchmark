import { z } from 'zod'
import { 遍历话语树, type 场景节点, type 话语节点, type 语域 } from '../model/ir/ir.js'
import { 流水线节点, type 节点产出, type 节点说明书, type 节点输入 } from '../model/pipeline/pipeline-node.js'

export let 语域参数Schema = z
  .object({
    说话方名称: z.string().trim().min(1),
    听话方名称: z.string().trim().min(1).nullable().describe('面向读者或观众时填 null'),
    权力差: z.number().min(-1).max(1).describe('说话方相对听话方的权力差，-1～1'),
    社交距离: z.number().min(0).max(1).describe('说话方与听话方的社交疏离程度，0～1'),
    语式媒介: z.enum(['即时对话', '短评吐槽', '正式长文', '独白']),
  })
  .strict()

export type 语域参数 = z.infer<typeof 语域参数Schema>

/**
 * 语域节点为场景节点建立说话方与听话方之间的语场、语旨与语式基座。
 * 理论基础：Halliday 系统功能语言学（SFL）的语域理论（Register Theory），
 * 涵盖语场（Field）、语旨（Tenor，权力差与社交距离）与语式（Mode，交际媒介）。
 * 里面保存了目标交际双方与语域参数，纯规则执行不依赖大模型。
 * 可以通过它为话语树中的场景节点写入或合并参与者语域约束。
 */
export class 语域节点 extends 流水线节点<语域参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '语域',
    依据: 'Halliday 系统功能语言学（SFL）的语域三要素：语场、语旨与语式',
    解决的问题: '确定特定说话方与听话方在场景中的地位差、亲疏关系与交际媒介',
    适用情形: '措辞分寸随双方地位与亲疏明显变化，或需要明确交际媒介的场景',
    输入: { 形态: '中间表示', 槽位: ['发声者们', '世界', '话语树'] },
    输出: { 形态: '中间表示', 槽位: ['场景语域'] },
  }
  public override readonly 最多修复次数 = 0

  public constructor(原始参数: unknown) {
    super(语域参数Schema, 原始参数)
  }

  protected override 实现(输入: 节点输入): Promise<节点产出> {
    let ir = this.要求中间表示(输入)
    if (ir.世界 === undefined || ir.话语树 === undefined) {
      throw new Error('语域节点缺少世界模型或话语树')
    }
    let 说话方 = this.查找发声者(ir.发声者们, this.参数.说话方名称)
    let 听话方 = this.参数.听话方名称 === null ? null : this.查找发声者(ir.发声者们, this.参数.听话方名称)
    if (说话方 === 听话方) throw new Error(`语域说话方与听话方不能相同：${说话方.名称}`)

    let 场景语域表 = new Map<场景节点, 语域>()
    let 关系项 = { 说话方, 听话方, 权力差: this.参数.权力差, 社交距离: this.参数.社交距离 }
    for (let 场景 of this.收集场景节点(ir.话语树)) {
      let 已有 = 场景.语域
      let 参与者关系 =
        已有 === undefined
          ? [关系项]
          : [...已有.参与者关系.filter((项) => !(项.说话方 === 说话方 && 项.听话方 === 听话方)), 关系项]
      场景语域表.set(
        场景,
        Object.freeze({
          语场话题: ir.世界.核心话题,
          语式媒介: this.参数.语式媒介,
          参与者关系: Object.freeze(参与者关系),
        }),
      )
    }

    return Promise.resolve({ 形态: '中间表示', 增量: { 补丁: { 场景语域表 } } })
  }

  protected override 检查(_输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '中间表示') return ['产出形态必须为中间表示']
    return 产出.增量.补丁?.场景语域表 === undefined ? ['未生成场景语域表'] : []
  }

  protected override 修复(_输入: 节点输入, 上次产出: 节点产出): Promise<节点产出> {
    return Promise.resolve(上次产出)
  }

  private 收集场景节点(话语树: 话语节点): readonly 场景节点[] {
    return 遍历话语树(话语树, (节点): 节点 is 场景节点 => 节点.类型 === '场景')
  }
}

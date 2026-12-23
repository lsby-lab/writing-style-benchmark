import { z } from 'zod'
import type { 从句关系, 句子节点, 小句节点, 论元实现, 题元角色 } from '../model/ir/ir.js'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'
import { 建立编号表 } from '../tools/tools.js'

let 题元角色Schema = z.enum(['施事', '受事', '与事', '工具', '处所', '原因', '目标'])
let 从句关系Schema = z.enum(['原因', '条件', '让步', '时间', '方式', '补足', '伴随'])

export let 信息裁剪参数Schema = z
  .object({
    发声者名称: z.string().trim().min(1),
    省略倾向: z.enum(['尽量保留完整', '适度承前省略', '高度凝练留白']),
    句法合并倾向: z.enum(['独立成句', '适度合并', '紧凑复合']),
  })
  .strict()

export type 信息裁剪参数 = z.infer<typeof 信息裁剪参数Schema>

let 信息裁剪决策Schema = z
  .object({
    句子决策: z
      .array(
        z
          .object({
            句子编号: z.string().trim().min(1),
            省略角色列表: z.array(题元角色Schema),
            代词化角色列表: z.array(题元角色Schema),
            并入目标句子编号: z.string().trim().min(1).nullable(),
            并入从句关系: 从句关系Schema.nullable(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 信息裁剪节点负责句法打包与指称裁剪，决定题元省略、代词化以及多命题的主从合并。
 * 理论基础：NLG 句子聚合（Sentence Aggregation / Clause Packaging）与零形回指理论。
 * 里面保存了目标发声者名称、省略与合并倾向参数以及模型调用器。
 * 可以通过它重塑句子与小句的嵌套结构，并校验跨句并入关系的有效性。
 */
export class 信息裁剪节点 extends 流水线节点<信息裁剪参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '信息裁剪',
    依据: 'NLG 句子聚合（Clause Packaging）与零形回指理论',
    解决的问题: '决定哪些题元可以承前省略或代词化，以及哪些相邻句子应合并为附属从句',
    适用情形: '需要自然流畅衔接、避免主语重复或将松散短句压成紧凑复合句',
    输入: { 形态: '中间表示', 槽位: ['发声者们', '话语树'] },
    输出: { 形态: '中间表示', 槽位: ['句子裁剪'] },
  }
  public override readonly 最多修复次数 = 2
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(信息裁剪参数Schema, 原始参数)
    this.模型 = 模型
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    return this.规划裁剪(输入, [])
  }

  protected override 检查(输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '中间表示') return ['产出形态必须为中间表示']
    let ir = this.要求中间表示(输入)
    if (ir.话语树 === undefined) return ['缺少话语树']
    let 发声者 = this.查找发声者(ir.发声者们, this.参数.发声者名称)
    let 目标句子 = this.收集话步句子(this.收集发声者话步(ir.话语树, 发声者)).filter((句子) => 句子.小句列表.length > 0)
    let 表 = 产出.增量.补丁?.句子替换表
    if (表 === undefined) return ['未生成句子替换表']
    return 目标句子.some((句子) => 表.has(句子) === false) ? ['存在未进行信息裁剪决策的句子'] : []
  }

  protected override async 修复(输入: 节点输入, _上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出> {
    return this.规划裁剪(输入, 问题列表)
  }

  private async 规划裁剪(输入: 节点输入, 修复意见: readonly string[]): Promise<节点产出> {
    let ir = this.要求中间表示(输入)
    if (ir.话语树 === undefined) throw new Error('信息裁剪节点缺少话语树')
    let 发声者 = this.查找发声者(ir.发声者们, this.参数.发声者名称)
    let 目标句子 = this.收集话步句子(this.收集发声者话步(ir.话语树, 发声者)).filter((句子) => 句子.小句列表.length > 0)
    let 句子替换表 = new Map<句子节点, 句子节点>()
    if (目标句子.length === 0) return { 形态: '中间表示', 增量: { 补丁: { 句子替换表 } } }

    let 编号表 = 建立编号表(目标句子, 'S')
    let 提示 = [
      `任务摘要：${ir.任务摘要}`,
      `发声者：${发声者.名称}（${发声者.描述}）`,
      `信息裁剪参数：${JSON.stringify(this.参数)}`,
      `待裁剪句子：${JSON.stringify(目标句子.map((句子) => ({ 句子编号: 编号表.取编号(句子), 内容摘要: this.描述句子摘要(句子) })))}`,
      `请为每个句子编号（${编号表.全部编号.join('、')}）决策省略、代词化与主从并入。`,
      ...(修复意见.length === 0 ? [] : [`上次存在问题，请修正：${修复意见.join('；')}`]),
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(信息裁剪决策Schema))}`,
    ].join('\n')

    await this.模型.调用JSON(
      '信息裁剪规划',
      '你是信息裁剪与句法打包规划器。决定承前省略、代词化与主从从句并入。',
      提示,
      信息裁剪决策Schema.transform((决策) => {
        let 裁剪缓存 = new Map<句子节点, 小句节点[]>()
        let 并入映射 = new Map<句子节点, { 目标: 句子节点; 关系: 从句关系 }>()

        for (let 项 of 决策.句子决策) {
          let 句子 = 编号表.编号到节点.get(项.句子编号)
          if (句子 === undefined) throw new Error(`未知句子编号：${项.句子编号}`)
          let 省略集 = new Set(项.省略角色列表)
          let 代词集 = new Set(项.代词化角色列表)
          裁剪缓存.set(
            句子,
            句子.小句列表.map((小句) => this.裁剪小句论元(小句, 省略集, 代词集)),
          )
          if (项.并入目标句子编号 !== null) {
            let 目标 = 编号表.编号到节点.get(项.并入目标句子编号)
            if (目标 === undefined || 目标 === 句子) throw new Error(`并入目标无效：${项.并入目标句子编号}`)
            if (项.并入从句关系 === null) throw new Error(`${项.句子编号} 并入时须提供并入从句关系`)
            并入映射.set(句子, { 目标, 关系: 项.并入从句关系 })
          }
        }

        let 额外从句 = new Map<句子节点, Array<{ 关系: 从句关系; 从句: 小句节点 }>>()
        for (let [源, { 目标, 关系 }] of 并入映射) {
          let 列表 = 额外从句.get(目标) ?? []
          for (let 小句 of 裁剪缓存.get(源) ?? []) 列表.push({ 关系, 从句: 小句 })
          额外从句.set(目标, 列表)
        }

        for (let 句子 of 目标句子) {
          if (并入映射.has(句子)) {
            句子替换表.set(句子, Object.freeze({ ...句子, 小句列表: Object.freeze([]) }))
            continue
          }
          let 小句们 = 裁剪缓存.get(句子) ?? []
          let 挂载 = 额外从句.get(句子)
          if (挂载 !== undefined && 挂载.length > 0 && 小句们[0] !== undefined) {
            let 首小句 = 小句们[0]
            let 更新首小句: 小句节点 = Object.freeze({
              ...首小句,
              附属从句: Object.freeze([
                ...(首小句.附属从句 ?? []),
                ...挂载.map((m) => Object.freeze({ 关系: m.关系, 从句: m.从句 })),
              ]),
            })
            句子替换表.set(句子, Object.freeze({ ...句子, 小句列表: Object.freeze([更新首小句, ...小句们.slice(1)]) }))
          } else {
            句子替换表.set(句子, Object.freeze({ ...句子, 小句列表: Object.freeze(小句们) }))
          }
        }
        return 句子替换表
      }),
    )

    return { 形态: '中间表示', 增量: { 补丁: { 句子替换表 } } }
  }

  private 裁剪小句论元(小句: 小句节点, 省略角色: ReadonlySet<题元角色>, 代词角色: ReadonlySet<题元角色>): 小句节点 {
    let 新论元表: Partial<Record<题元角色, 论元实现>> = {}
    for (let [角色, 实现] of Object.entries(小句.论元实现表) as Array<[题元角色, 论元实现 | undefined]>) {
      if (实现 === undefined) continue
      let 指称方式 = 省略角色.has(角色) ? '省略' : 代词角色.has(角色) ? '代词' : 实现.指称方式
      新论元表[角色] = Object.freeze({ ...实现, 指称方式 })
    }
    return Object.freeze({ ...小句, 论元实现表: Object.freeze(新论元表) })
  }
}

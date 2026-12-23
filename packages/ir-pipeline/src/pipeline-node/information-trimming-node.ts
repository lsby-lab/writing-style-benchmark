import { z } from 'zod'
import {
  更新话语树,
  遍历话语树,
  type 互动话步节点,
  type 从句关系,
  type 修辞复合节点,
  type 句子节点,
  type 小句节点,
  type 论元实现,
  type 话语节点,
  type 题元角色,
} from '../model/ir/ir.js'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'
import { 建立编号表, 描述无效引用 } from '../tools/tools.js'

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
    改写结构: true,
  }
  public override readonly 最多修复次数 = 2
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(信息裁剪参数Schema, 原始参数)
    this.模型 = this.包装模型(模型)
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    return this.规划裁剪(输入, [])
  }

  protected override 检查(_输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '中间表示') return ['产出形态必须为中间表示']
    return 产出.ir.话语树 === undefined ? ['缺少话语树'] : []
  }

  protected override async 修复(输入: 节点输入, _上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出> {
    return this.规划裁剪(输入, 问题列表)
  }

  private async 规划裁剪(输入: 节点输入, 修复意见: readonly string[]): Promise<节点产出> {
    let ir = this.要求中间表示(输入)
    if (ir.话语树 === undefined) throw new Error('信息裁剪节点缺少话语树')
    let 发声者 = this.查找发声者(ir.发声者们, this.参数.发声者名称)
    let 话语树 = ir.话语树
    let 目标句子 = this.收集话步句子(this.收集发声者话步(话语树, 发声者)).filter((句子) => 句子.小句列表.length > 0)
    if (目标句子.length === 0) return { 形态: '中间表示', ir }

    let 编号表 = 建立编号表(目标句子, 'S')
    let 话步表 = new Map<句子节点, 互动话步节点>()
    for (let 话步 of this.收集发声者话步(话语树, 发声者)) {
      for (let 句子 of this.收集话步句子([话步])) 话步表.set(句子, 话步)
    }
    let 话步编号表 = 建立编号表([...new Set(话步表.values())], 'U')
    let 取话步编号 = (句子: 句子节点): string => {
      let 话步 = 话步表.get(句子)
      if (话步 === undefined) throw new Error('句子不属于任何话步')
      return 话步编号表.取编号(话步)
    }
    // 作为修辞复合核心的句子有依附它的卫星，并入他句后卫星会失去核心
    let 核心句子集 = new Set<话语节点>(
      遍历话语树(话语树, (节点): 节点 is 修辞复合节点 => 节点.类型 === '修辞复合').map((复合) => 复合.核心),
    )
    let 提示 = [
      `任务摘要：${ir.任务摘要}`,
      `发声者：${发声者.名称}（${发声者.描述}）`,
      `信息裁剪参数：${JSON.stringify(this.参数)}`,
      `待裁剪句子：${JSON.stringify(目标句子.map((句子) => ({ 句子编号: 编号表.取编号(句子), 话步编号: 取话步编号(句子), 可并入他句: 核心句子集.has(句子) === false, 内容摘要: this.描述句子摘要(句子) })))}`,
      `请为每个句子编号（${编号表.全部编号.join('、')}）决策省略、代词化与主从并入。`,
      '句子只能并入同一话步编号内的句子；并入目标自身不能再并入别的句子；「可并入他句」为 false 的句子不能并入。',
      ...(修复意见.length === 0 ? [] : [`上次存在问题，请修正：${修复意见.join('；')}`]),
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(信息裁剪决策Schema))}`,
    ].join('\n')

    let { 句子替换表, 并入句子集 } = await this.模型.调用JSON(
      '信息裁剪规划',
      '你是信息裁剪与句法打包规划器。决定承前省略、代词化与主从从句并入。',
      提示,
      信息裁剪决策Schema.transform((决策) => {
        let 句子替换表 = new Map<句子节点, 句子节点>()
        let 并入句子集 = new Set<句子节点>()
        let 裁剪缓存 = new Map<句子节点, 小句节点[]>()
        let 并入映射 = new Map<句子节点, { 目标: 句子节点; 关系: 从句关系 }>()

        for (let 项 of 决策.句子决策) {
          let 句子 = 编号表.编号到节点.get(项.句子编号)
          if (句子 === undefined)
            throw new Error(描述无效引用('句子编号', 项.句子编号, '待处理的句子编号', 编号表.全部编号))
          let 省略集 = new Set(项.省略角色列表)
          let 代词集 = new Set(项.代词化角色列表)
          裁剪缓存.set(
            句子,
            句子.小句列表.map((小句) => this.裁剪小句论元(小句, 省略集, 代词集)),
          )
          if (项.并入目标句子编号 !== null) {
            let 目标 = 编号表.编号到节点.get(项.并入目标句子编号)
            if (目标 === undefined) {
              throw new Error(
                描述无效引用(`${项.句子编号} 的并入目标`, 项.并入目标句子编号, '待处理的句子编号', 编号表.全部编号),
              )
            }
            if (目标 === 句子) throw new Error(`${项.句子编号} 不能并入自己`)
            if (项.并入从句关系 === null) throw new Error(`${项.句子编号} 并入时须提供并入从句关系`)
            if (核心句子集.has(句子)) throw new Error(`${项.句子编号} 带有修辞卫星，不能并入他句`)
            if (取话步编号(句子) !== 取话步编号(目标)) {
              throw new Error(`${项.句子编号} 与并入目标 ${项.并入目标句子编号} 不在同一话步`)
            }
            并入映射.set(句子, { 目标, 关系: 项.并入从句关系 })
          }
        }
        for (let [源, { 目标 }] of 并入映射) {
          if (并入映射.has(目标)) {
            throw new Error(`${编号表.取编号(源)} 的并入目标 ${编号表.取编号(目标)} 自身也并入了他句，须选择保留的句子`)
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
            并入句子集.add(句子)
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
        return { 句子替换表, 并入句子集 }
      }),
    )

    let 新话语树 = 更新话语树(话语树, {
      句子: (句子, 原节点) => 句子替换表.get(原节点) ?? 句子,
      序列: (序列, 原节点) => ({
        ...序列,
        子节点: 序列.子节点.filter((_子, 下标) => {
          let 原子节点 = 原节点.子节点[下标]
          return 原子节点?.类型 !== '句子' || 并入句子集.has(原子节点) === false
        }),
      }),
    })
    return { 形态: '中间表示', ir: { ...ir, 话语树: 新话语树 } }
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

import { z } from 'zod'
import type { 写作IR } from '../model/ir/ir.js'
import type { 模型调用器 } from '../model/pipeline/pipeline-node.js'
import { 流水线, type 流水线节点条目 } from '../model/pipeline/pipeline.js'
import type { 节点注册表 } from './node-registry.js'

let 流水线规划Schema = z
  .object({
    思路: z.string().trim().min(1).describe('先分析任务需要哪些节点、发声者与连接顺序，再填写节点与边'),
    节点列表: z
      .array(
        z
          .object({
            名称: z.string().trim().min(1).describe('本次流水线中节点的唯一名称，例如：内容、叙事、言语行为_我、成文'),
            类型: z.string().trim().min(1).describe('节点说明书中的标识'),
            参数: z.record(z.string(), z.unknown()).describe('严格符合该节点参数协议的对象'),
          })
          .strict(),
      )
      .min(1),
    边列表: z.array(z.object({ 从: z.string().trim().min(1), 到: z.string().trim().min(1) }).strict()),
  })
  .strict()

type 流水线规划数据 = z.infer<typeof 流水线规划Schema>

/**
 * 流水线规划器负责调用 AI 将自然语言任务（或质检修改意见）编排成流水线 DAG，
 * 并在生成后执行首尾形态、槽位依赖与发声者一致性检查，不合格时自动打回重排。
 */
export class 流水线规划器 {
  private readonly 注册表: 节点注册表
  private readonly 规划模型: 模型调用器
  private readonly 节点模型: 模型调用器

  public constructor(注册表: 节点注册表, 规划模型: 模型调用器, 节点模型: 模型调用器) {
    this.注册表 = 注册表
    this.规划模型 = 规划模型
    this.节点模型 = 节点模型
  }

  public async 规划首轮流水线(任务: string): Promise<流水线> {
    let 提示 = [
      '你是写作流水线架构师。请根据写作任务，从可用节点清单中选择合适节点并连接成有向无环图（DAG）。',
      '',
      '## 硬性约束',
      '1. 整条流水线必须有且仅有一个入口节点（输入形态为「自然语言」，通常为「内容构建」），且有且仅有一个出口节点（输出形态为「自然语言」，即「成文渲染」）。',
      '2. 每条边的上游输出形态必须与下游输入形态一致，且下游所需的中间表示槽位必须已被上游祖先累计产出。',
      '3. 同层并行分支在汇合时会自动执行三方合并；修改不同发声者或不同维度的节点可直接并行并在下游汇合。',
      '4. 若有多个发声者需要表达层节点（如言语行为、礼貌、韵律等），请在各自节点参数中填准「发声者名称」，且须全部包含在入口节点「内容构建」的「约定发声者列表」中。',
      '',
      '## 可用节点清单',
      this.注册表.导出能力说明文本(),
      '',
      '## 写作任务',
      任务,
      '',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(流水线规划Schema))}`,
    ].join('\n')

    return this.规划模型.调用JSON(
      '首轮流水线规划',
      '你是严谨的流水线规划器，只输出合法的流水线规划 JSON。',
      提示,
      流水线规划Schema.transform((数据) => this.构建并检查首轮流水线(数据)),
    )
  }

  public async 规划修复流水线(输入: { 任务: string; 渲染前IR: 写作IR; 修改意见: readonly string[] }): Promise<流水线> {
    let 已有槽位 = this.提取已有槽位(输入.渲染前IR)
    let 发声者名单 = 输入.渲染前IR.发声者们.map((者) => 者.名称)
    let 提示 = [
      '你是写作流水线修复规划器。成文结果未通过质检，请基于当前的中间表示规划一条修复流水线并重新成文。',
      '',
      '## 硬性约束',
      `1. 当前中间表示已具备以下槽位：${[...已有槽位].join('、')}。修复流水线可直接从任意需要这些槽位的节点起步，不得再次使用「内容构建」。`,
      '2. 修复流水线必须有且仅有一个出口节点，且输出形态为「自然语言」（即「成文渲染」）。',
      `3. 节点参数中引用的发声者名称必须来自当前已有发声者：${发声者名单.join('、')}。`,
      '',
      '## 可用节点清单',
      this.注册表.导出能力说明文本(),
      '',
      '## 原始写作任务',
      输入.任务,
      '',
      '## 质检修改意见',
      ...输入.修改意见.map((条, 下标) => `${String(下标 + 1)}. ${条}`),
      '',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(流水线规划Schema))}`,
    ].join('\n')

    return this.规划模型.调用JSON(
      '修复流水线规划',
      '你是流水线修复规划器，只输出解决当前质检问题的最小修复流水线 JSON。',
      提示,
      流水线规划Schema.transform((数据) => this.构建并检查修复流水线(数据, 已有槽位, new Set(发声者名单))),
    )
  }

  public 提取已有槽位(ir: 写作IR): Set<string> {
    let 槽位 = new Set<string>()
    if (ir.发声者们.length > 0) 槽位.add('发声者们')
    if (ir.世界 !== undefined) 槽位.add('世界')
    if (ir.叙事大纲 !== undefined) 槽位.add('叙事大纲')
    if (ir.话语树 !== undefined) 槽位.add('话语树')
    return 槽位
  }

  private 构建并检查首轮流水线(数据: 流水线规划数据): 流水线 {
    let 条目列表 = this.实例化节点(数据)
    let 图 = new 流水线(条目列表, 数据.边列表)
    let 入口们 = 图.获得入口节点名列表()
    let 出口们 = 图.获得出口节点名列表()
    let 问题: string[] = []

    if (入口们.length !== 1) {
      问题.push(`首轮流水线必须有且仅有一个入口节点，当前有 ${String(入口们.length)} 个`)
    } else if (入口们[0] !== undefined) {
      let 入口 = 图.获得节点(入口们[0])
      if (入口.获得说明书().输入.形态 !== '自然语言') {
        问题.push(`首轮流水线入口节点「${入口们[0]}」的输入形态必须为「自然语言」`)
      }
    }

    if (出口们.length !== 1) {
      问题.push(`首轮流水线必须有且仅有一个出口节点，当前有 ${String(出口们.length)} 个`)
    } else if (出口们[0] !== undefined) {
      let 出口 = 图.获得节点(出口们[0])
      if (出口.获得说明书().输出.形态 !== '自然语言') {
        问题.push(`首轮流水线出口节点「${出口们[0]}」的输出形态必须为「自然语言」`)
      }
    }

    let 约定发声者 = this.提取约定发声者集合(条目列表)
    if (约定发声者 !== null) {
      this.校验节点发声者引用(条目列表, 约定发声者, 问题)
    }

    if (问题.length > 0) throw new Error(`流水线业务检查未通过：\n${问题.join('\n')}`)
    return 图
  }

  private 构建并检查修复流水线(
    数据: 流水线规划数据,
    已有槽位: ReadonlySet<string>,
    已知发声者: ReadonlySet<string>,
  ): 流水线 {
    let 条目列表 = this.实例化节点(数据)
    let 图 = new 流水线(条目列表, 数据.边列表, 已有槽位)
    let 出口们 = 图.获得出口节点名列表()
    let 问题: string[] = []

    for (let 条目 of 条目列表) {
      if (条目.节点.获得说明书().输入.形态 === '自然语言') {
        问题.push(`修复流水线不得包含自然语言入口节点「${条目.名称}」`)
      }
    }
    if (出口们.length !== 1) {
      问题.push(`修复流水线必须有且仅有一个出口节点，当前有 ${String(出口们.length)} 个`)
    } else if (出口们[0] !== undefined) {
      let 出口 = 图.获得节点(出口们[0])
      if (出口.获得说明书().输出.形态 !== '自然语言') {
        问题.push(`修复流水线出口节点「${出口们[0]}」的输出形态必须为「自然语言」`)
      }
    }
    this.校验节点发声者引用(条目列表, 已知发声者, 问题)
    if (问题.length > 0) throw new Error(`修复流水线检查未通过：\n${问题.join('\n')}`)
    return 图
  }

  private 实例化节点(数据: 流水线规划数据): 流水线节点条目[] {
    let 错误: string[] = []
    let 条目列表: 流水线节点条目[] = []
    for (let 项 of 数据.节点列表) {
      try {
        let 节点 = this.注册表.构建节点(项.类型, this.节点模型, 项.参数)
        条目列表.push({ 名称: 项.名称, 节点 })
      } catch (err) {
        错误.push(
          `节点「${项.名称}」（类型：${项.类型}）参数或构造失败：${err instanceof Error ? err.message : String(err)}`,
        )
      }
    }
    if (错误.length > 0) throw new Error(错误.join('\n'))
    return 条目列表
  }

  private 提取约定发声者集合(条目列表: readonly 流水线节点条目[]): Set<string> | null {
    for (let 条目 of 条目列表) {
      if (条目.节点.获得说明书().标识 === '内容构建') {
        let 参数 = 条目.节点.获得参数() as { 约定发声者列表?: readonly string[] }
        if (Array.isArray(参数.约定发声者列表)) return new Set(参数.约定发声者列表)
      }
    }
    return null
  }

  private 校验节点发声者引用(
    条目列表: readonly 流水线节点条目[],
    合法发声者: ReadonlySet<string>,
    问题: string[],
  ): void {
    for (let 条目 of 条目列表) {
      let 参数 = 条目.节点.获得参数() as Record<string, unknown>
      for (let 键 of ['发声者名称', '说话方名称', '听话方名称']) {
        let 值 = 参数[键]
        if (typeof 值 === 'string' && 合法发声者.has(值) === false) {
          问题.push(`节点「${条目.名称}」的「${键}」引用了未约定的发声者「${值}」`)
        }
      }
    }
  }
}

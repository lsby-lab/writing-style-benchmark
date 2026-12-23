import { z } from 'zod'
import type { 写作IR, 发声者类别 } from '../model/ir/ir.js'
import { 合成自然语言, type 模型调用器 } from '../model/pipeline/pipeline-node.js'
import { 流水线, type 流水线初始输入, type 流水线节点条目 } from '../model/pipeline/pipeline.js'
import { 内容构建节点 } from '../pipeline-node/content-node.js'
import { 描述无效引用 } from '../tools/tools.js'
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
 * 流水线规划器负责调用 AI，根据用户的话和手头已有的东西编排流水线 DAG，
 * 并在生成后检查出口形态、槽位依赖与发声者一致性，不合格时自动打回重排。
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

  public async 规划流水线(输入: 流水线初始输入): Promise<流水线> {
    let 已有槽位 = 输入.ir === undefined ? new Set<string>() : this.提取已有槽位(输入.ir)
    let 已知发声者 = new Map((输入.ir?.发声者们 ?? []).map((者) => [者.名称, 者.类别]))
    let 提示 = [
      '你是写作流水线架构师。先弄清用户最后想拿到什么、手头文字中哪些必须原样保住，再从可用节点清单中选出合适的节点，连接成有向无环图（DAG）。',
      '没有固定的套路：从哪里开始、用几个节点都由你决定。只用一个节点就能做好的，不要多加；需要重新构思的，不要为了省事跳过规划。',
      '',
      '## 手头有什么',
      '- 用户的话（见最后一节，可能附有现成稿件）。输入为自然语言的节点，没有上游时直接读取它，有上游时把上游写出的文字当作现有稿件。',
      输入.ir === undefined
        ? '- 没有现成的中间表示。需要中间表示的节点，必须先由上游产出所需槽位。'
        : `- 现有稿件对应的中间表示，已具备槽位：${[...已有槽位].join('、')}；发声者：${[...已知发声者].map(([名称, 类别]) => `${名称}（${类别}）`).join('、')}。所需槽位都已具备的节点可以直接作为起点，只重做需要改变的层次。`,
      '',
      '## 硬性约束',
      '1. 有且仅有一个出口节点，且其输出形态为「自然语言」。一个节点可以同时是起点和出口。',
      '2. 每条边的上游输出形态必须与下游输入形态一致，且下游所需的中间表示槽位必须已经具备或已被上游祖先累计产出。',
      '3. 同层并行分支在汇合时会自动执行三方合并；修改不同发声者或不同维度的节点可直接并行并在下游汇合。标明「改写结构」的节点例外：带「发声者名称」参数的，不能与同一发声者的其他节点并行；不带的，不能与任何节点并行，都须用边排出先后。',
      '4. 节点参数中的发声者名称，用了「内容构建」时必须来自它的「约定发声者列表」，否则必须来自现有中间表示的发声者。',
      '5. 「约定发声者列表」要同时定好每个发声者的类别，后续不再更改；节点说明写了只能用于某些类别的，不得填其他类别的发声者。',
      '',
      '## 可用节点清单',
      this.注册表.导出能力说明文本(),
      '',
      合成自然语言({ ...输入, 文本: 输入.稿件 === undefined ? `## 用户的话\n${输入.文本}` : 输入.文本 }),
      '',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(流水线规划Schema))}`,
    ].join('\n')

    return this.规划模型.调用JSON(
      '流水线规划',
      '你是严谨的流水线规划器，只输出合法的流水线规划 JSON。',
      提示,
      流水线规划Schema.transform((数据) => this.构建并检查流水线(数据, 已有槽位, 已知发声者)),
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

  private 构建并检查流水线(
    数据: 流水线规划数据,
    已有槽位: ReadonlySet<string>,
    已知发声者: ReadonlyMap<string, 发声者类别>,
  ): 流水线 {
    let 条目列表 = this.实例化节点(数据)
    let 图 = new 流水线(条目列表, 数据.边列表, 已有槽位)
    let 出口们 = 图.获得出口节点名列表()
    let 问题: string[] = []

    if (出口们.length !== 1) {
      问题.push(`流水线必须有且仅有一个出口节点，当前有 ${String(出口们.length)} 个：${出口们.join('、')}`)
    } else if (出口们[0] !== undefined) {
      let 出口 = 图.获得节点(出口们[0])
      if (出口.获得说明书().输出.形态 !== '自然语言') {
        问题.push(`流水线出口节点「${出口们[0]}」的输出形态必须为「自然语言」`)
      }
    }
    if (条目列表.filter(({ 节点 }) => 节点 instanceof 内容构建节点).length > 1) {
      问题.push('「内容构建」最多只能使用一次')
    }

    this.校验节点发声者引用(条目列表, this.提取约定发声者(条目列表) ?? 已知发声者, 问题)
    if (问题.length > 0) throw new Error(`流水线业务检查未通过：\n${问题.join('\n')}`)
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

  private 提取约定发声者(条目列表: readonly 流水线节点条目[]): Map<string, 发声者类别> | null {
    for (let { 节点 } of 条目列表) {
      if (节点 instanceof 内容构建节点) {
        return new Map(节点.获得参数().约定发声者列表.map((项) => [项.名称, 项.类别]))
      }
    }
    return null
  }

  private 校验节点发声者引用(
    条目列表: readonly 流水线节点条目[],
    合法发声者: ReadonlyMap<string, 发声者类别>,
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

      let 适用类别 = 条目.节点.获得说明书().适用发声者类别
      let 作用发声者 = 条目.节点.获得作用发声者()
      if (适用类别 === undefined || 作用发声者 === null) continue
      let 类别 = 合法发声者.get(作用发声者)
      if (类别 === undefined || 适用类别.includes(类别)) continue
      let 可选 = [...合法发声者].filter(([, 项]) => 适用类别.includes(项)).map(([名称]) => 名称)
      let 说明 = 描述无效引用(
        `节点「${条目.名称}」的「发声者名称」`,
        作用发声者,
        `${适用类别.join('、')}类的发声者`,
        可选,
        类别,
      )
      问题.push(`${说明}；没有合适的就去掉这个节点`)
    }
  }
}

import { z } from 'zod'
import {
  更新话语树,
  type 句子节点,
  type 小句节点,
  type 态度评价,
  type 论元实现,
  type 评价介入,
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

export let 评价参数Schema = z
  .object({
    发声者名称: z.string().trim().min(1),
    默认介入倾向: z.enum(['独白断言', '留白试探', '自我改口', '混合切换']),
    修饰克制度: z.enum(['极简白描', '动词内化为主', '允许感官修饰']),
    评价密度: z.enum(['低', '中', '高']),
  })
  .strict()

export type 评价参数 = z.infer<typeof 评价参数Schema>

let 态度Schema = z
  .object({
    态度类型: z.enum(['无显性评价', '情感', '评判', '鉴赏']),
    级差力度: z.enum(['低', '中', '高']),
    修饰方式: z.enum(['零修饰白描', '动词内化方式', '具象感官修饰']),
    目标修饰词: z.string().trim().min(1).nullable(),
  })
  .strict()

let 评价决策Schema = z
  .object({
    句子介入决策: z
      .array(
        z
          .object({ 句子编号: z.string().trim().min(1), 介入方式: z.enum(['独白断言', '留白试探', '自我改口']) })
          .strict(),
      )
      .min(1),
    小句态度决策: z.array(
      z
        .object({
          小句编号: z.string().trim().min(1),
          谓词评价: 态度Schema,
          论元评价列表: z.array(z.object({ 实体名称: z.string().trim().min(1), 评价: 态度Schema }).strict()),
        })
        .strict(),
    ),
  })
  .strict()

/**
 * 评价策略节点负责整句的立场介入姿态以及小句内谓词/论元的态度与级差。
 * 理论基础：Martin & White (2005) 评价理论（Appraisal Theory：态度、介入与级差）
 * 与 Hovy (1988) 语用词化修饰策略。
 * 里面保存了目标发声者名称、介入倾向、修饰克制度与评价密度参数，以及模型调用器。
 * 可以通过它协同标注句级介入与小句级态度，并校验修饰方式与目标修饰词的一致性。
 */
export class 评价策略节点 extends 流水线节点<评价参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '评价策略',
    依据: 'Martin & White (2005) 评价系统（态度、介入、级差）；Hovy (1988) 语用词化策略',
    解决的问题: '确定整句话的介入姿态（断言/留白/改口）以及对具体动作与实体的态度评价与修饰方式',
    适用情形: '发声者带有主观情感、褒贬或审美判断，需控制表态密度与修饰克制程度',
    输入: { 形态: '中间表示', 槽位: ['发声者们', '话语树'] },
    输出: { 形态: '中间表示', 槽位: ['句子介入', '小句评价'] },
  }
  public override readonly 最多修复次数 = 2
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(评价参数Schema, 原始参数)
    this.模型 = this.包装模型(模型)
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    return this.规划评价(输入, [])
  }

  protected override 检查(_输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '中间表示') return ['产出形态必须为中间表示']
    if (产出.ir.话语树 === undefined) return ['缺少话语树']
    let 发声者 = this.查找发声者(产出.ir.发声者们, this.参数.发声者名称)
    let 目标句子 = this.收集话步句子(this.收集发声者话步(产出.ir.话语树, 发声者))
    let 目标小句 = this.收集句子小句(目标句子)

    let 问题: string[] = []
    if (目标句子.some((句子) => 句子.评价介入 === undefined)) 问题.push('存在未标注介入姿态的句子')
    for (let 小句 of 目标小句) {
      if (小句.谓词实现.评价 !== null) this.校验态度(小句.谓词实现.评价, '谓词评价', 问题)
      for (let 项 of Object.values(小句.论元实现表)) {
        if (项.评价 !== null) this.校验态度(项.评价, '论元评价', 问题)
      }
    }
    return 问题
  }

  protected override async 修复(输入: 节点输入, _上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出> {
    return this.规划评价(输入, 问题列表)
  }

  private async 规划评价(输入: 节点输入, 修复意见: readonly string[]): Promise<节点产出> {
    let ir = this.要求中间表示(输入)
    if (ir.话语树 === undefined) throw new Error('评价策略节点缺少话语树')
    let 发声者 = this.查找发声者(ir.发声者们, this.参数.发声者名称)
    let 话语树 = ir.话语树
    let 目标句子 = this.收集话步句子(this.收集发声者话步(话语树, 发声者))
    let 目标小句 = this.收集句子小句(目标句子)
    if (目标句子.length === 0) return { 形态: '中间表示', ir }

    let 句子编号表 = 建立编号表(目标句子, 'S')
    let 小句编号表 = 建立编号表(目标小句, 'C')

    let 提示 = [
      `任务摘要：${ir.任务摘要}`,
      `发声者：${发声者.名称}（${发声者.描述}，说话方式：${发声者.说话方式 ?? '无'}）`,
      `评价参数：${JSON.stringify(this.参数)}`,
      `待决策句子：${JSON.stringify(目标句子.map((句子) => ({ 句子编号: 句子编号表.取编号(句子), 内容摘要: this.描述句子摘要(句子) })))}`,
      `待决策小句：${JSON.stringify(
        目标小句.map((小句) => ({
          小句编号: 小句编号表.取编号(小句),
          语义摘要: this.描述小句摘要(小句),
          涉及实体: Object.values(小句.论元实现表).map((项) => 项.实体.概念原型),
        })),
      )}`,
      '注意：零修饰白描与动词内化方式下目标修饰词须为 null；具象感官修饰须提供目标修饰词。',
      ...(修复意见.length === 0 ? [] : [`上次存在问题，请修正：${修复意见.join('；')}`]),
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(评价决策Schema))}`,
    ].join('\n')

    let { 句子介入表, 小句评价表 } = await this.模型.调用JSON(
      '评价策略规划',
      '你是评价与级差规划器（Martin & White）。为整句话定介入姿态，为小句定态度评价。',
      提示,
      评价决策Schema.transform((决策) => {
        let 句子介入表 = new Map<句子节点, 评价介入>()
        let 小句评价表 = new Map<
          小句节点,
          Readonly<{ 谓词评价: 态度评价 | null; 论元评价表: ReadonlyMap<string, 态度评价> }>
        >()
        for (let 项 of 决策.句子介入决策) {
          let 句子 = 句子编号表.编号到节点.get(项.句子编号)
          if (句子 === undefined)
            throw new Error(描述无效引用('句子编号', 项.句子编号, '待处理的句子编号', 句子编号表.全部编号))
          句子介入表.set(句子, 项.介入方式)
        }
        for (let 项 of 决策.小句态度决策) {
          let 小句 = 小句编号表.编号到节点.get(项.小句编号)
          if (小句 === undefined)
            throw new Error(描述无效引用('小句编号', 项.小句编号, '待处理的小句编号', 小句编号表.全部编号))
          let 论元评价表 = new Map<string, 态度评价>()
          for (let 论元项 of 项.论元评价列表) {
            论元评价表.set(论元项.实体名称, { ...论元项.评价 })
          }
          小句评价表.set(小句, { 谓词评价: { ...项.谓词评价 }, 论元评价表 })
        }
        return { 句子介入表, 小句评价表 }
      }),
    )

    let 新话语树 = 更新话语树(话语树, {
      句子: (句子, 原节点) => ({ ...句子, 评价介入: 句子介入表.get(原节点) ?? 句子.评价介入 }),
      小句: (小句, 原节点) => {
        let 评价项 = 小句评价表.get(原节点)
        if (评价项 === undefined) return 小句
        let 新论元表: Partial<Record<题元角色, 论元实现>> = {}
        for (let [角色, 实现] of Object.entries(小句.论元实现表) as Array<[题元角色, 论元实现 | undefined]>) {
          if (实现 === undefined) continue
          let 论元评价 = 评价项.论元评价表.get(实现.实体.概念原型) ?? 实现.评价
          新论元表[角色] = { ...实现, 评价: 论元评价 }
        }
        return { ...小句, 谓词实现: { ...小句.谓词实现, 评价: 评价项.谓词评价 }, 论元实现表: 新论元表 }
      },
    })
    return { 形态: '中间表示', ir: { ...ir, 话语树: 新话语树 } }
  }

  private 校验态度(评价: 态度评价, 位置: string, 问题: string[]): void {
    if ((评价.修饰方式 === '零修饰白描' || 评价.修饰方式 === '动词内化方式') && 评价.目标修饰词 !== null) {
      问题.push(`${位置}：${评价.修饰方式}下目标修饰词须为 null`)
    }
    if (评价.修饰方式 === '具象感官修饰' && 评价.目标修饰词 === null) {
      问题.push(`${位置}：具象感官修饰须提供具体的目标修饰词`)
    }
  }
}

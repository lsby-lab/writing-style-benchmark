import { z } from 'zod'
import { 更新话语树, 遍历话语树, type 修辞复合节点, type 句子节点 } from '../model/ir/ir.js'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'
import { 建立编号表, 描述无效引用 } from '../tools/tools.js'

let 卫星类型Schema = z.enum(['详述细化', '心理推演', '背景补全', '现场环境', '让步考量'])

export let 修辞扩展参数Schema = z
  .object({
    发声者名称: z.string().trim().min(1),
    扩展强度: z.enum(['克制留白', '均衡展开', '细腻丰沛']),
    偏好扩展方向: z.enum(['心理推演为主', '现场感官为主', '逻辑因果为主', '均衡']),
    最大卫星数: z.number().int().min(1).max(5),
    允许卫星类型: z.array(卫星类型Schema).min(1),
  })
  .strict()

export type 修辞扩展参数 = z.infer<typeof 修辞扩展参数Schema>

/**
 * 修辞扩展节点围绕核心句子展开依附性的修辞卫星，构成核心—卫星递归树结构。
 * 理论基础：Mann & Thompson (1988) 修辞结构理论（RST）与 Halliday 逻辑-语义扩展（详述/延伸/增强）。
 * 里面保存了目标发声者名称、扩展强度与卫星白名单参数，以及模型调用器。
 * 可以通过它为核心句子构造修辞复合节点、校验卫星数量与类型约束并在违规时自动修复。
 */
export class 修辞扩展节点 extends 流水线节点<修辞扩展参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '修辞扩展',
    依据: 'Mann & Thompson (1988) 修辞结构理论（RST）核心—卫星结构；Halliday 逻辑-语义扩展',
    解决的问题: '围绕主干核心句子展开依附的细节、心理、背景、现场环境或让步考量卫星',
    适用情形: '发声者说话铺展或目标篇幅充裕，需要在主干外展开辅助话语',
    输入: { 形态: '中间表示', 槽位: ['发声者们', '话语树'] },
    输出: { 形态: '中间表示', 槽位: ['修辞包裹'] },
    改写结构: true,
  }
  public override readonly 最多修复次数 = 2
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(修辞扩展参数Schema, 原始参数)
    this.模型 = this.包装模型(模型)
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    return this.规划扩展(输入, [])
  }

  protected override 检查(_输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '中间表示') return ['产出形态必须为中间表示']
    if (产出.ir.话语树 === undefined) return ['缺少话语树']
    let 发声者 = this.查找发声者(产出.ir.发声者们, this.参数.发声者名称)
    let 问题: string[] = []
    for (let 话步 of this.收集发声者话步(产出.ir.话语树, 发声者)) {
      let 复合们 = 遍历话语树(话步.内容, (节点): 节点 is 修辞复合节点 => 节点.类型 === '修辞复合')
      for (let 复合 of 复合们) {
        if (复合.卫星列表.length > this.参数.最大卫星数) {
          问题.push(`卫星数量 ${String(复合.卫星列表.length)} 超过上限 ${String(this.参数.最大卫星数)}`)
        }
        for (let 卫星 of 复合.卫星列表) {
          if (this.参数.允许卫星类型.includes(卫星.关系 as z.infer<typeof 卫星类型Schema>) === false) {
            问题.push(`不允许的卫星类型：${卫星.关系}`)
          }
        }
      }
    }
    return 问题
  }

  protected override async 修复(输入: 节点输入, _上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出> {
    return this.规划扩展(输入, 问题列表)
  }

  private async 规划扩展(输入: 节点输入, 修复意见: readonly string[]): Promise<节点产出> {
    let ir = this.要求中间表示(输入)
    if (ir.话语树 === undefined) throw new Error('修辞扩展节点缺少话语树')
    let 发声者 = this.查找发声者(ir.发声者们, this.参数.发声者名称)
    let 由本人说出 = 发声者.类别 === '人物'
    let 话语树 = ir.话语树
    let 目标句子 = this.收集话步句子(this.收集发声者话步(话语树, 发声者)).filter((句子) => 句子.小句列表.length > 0)
    if (目标句子.length === 0) return { 形态: '中间表示', ir }

    let 编号表 = 建立编号表(目标句子, 'S')
    let 决策Schema = z
      .object({
        句子决策: z
          .array(
            z
              .object({
                句子编号: z.string().trim().min(1),
                卫星列表: z
                  .array(z.object({ 关系: 卫星类型Schema, 扩展方向: z.string().trim().min(1) }).strict())
                  .max(this.参数.最大卫星数),
              })
              .strict(),
          )
          .min(1),
      })
      .strict()

    let 提示 = [
      `任务摘要：${ir.任务摘要}`,
      `发声者：${发声者.名称}（${发声者.描述}）`,
      `修辞扩展参数：${JSON.stringify(this.参数)}`,
      `待扩展句子：${JSON.stringify(目标句子.map((句子) => ({ 句子编号: 编号表.取编号(句子), 内容摘要: this.描述句子摘要(句子) })))}`,
      `请为需要展开的句子编号（${编号表.全部编号.join('、')}）安排卫星列表，不需要展开填 []。`,
      ...(由本人说出
        ? [
            '发声者是人物，卫星也是此人接着说出口的话：扩展方向写此人会说什么，不写其心里想什么，也不写旁人对其动作、神态与处境的解说。',
          ]
        : []),
      ...(修复意见.length === 0 ? [] : [`上次存在问题，请修正：${修复意见.join('；')}`]),
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(决策Schema))}`,
    ].join('\n')

    let 修辞包裹表 = await this.模型.调用JSON(
      '修辞扩展规划',
      '你是修辞结构规划器（RST）。为核心句子安排依附卫星。',
      提示,
      决策Schema.transform((决策) => {
        let 修辞包裹表 = new Map<句子节点, 修辞复合节点>()
        for (let 项 of 决策.句子决策) {
          let 句子 = 编号表.编号到节点.get(项.句子编号)
          if (句子 === undefined)
            throw new Error(描述无效引用('句子编号', 项.句子编号, '待处理的句子编号', 编号表.全部编号))
          if (项.卫星列表.length === 0) continue
          修辞包裹表.set(
            句子,
            Object.freeze({
              类型: '修辞复合',
              核心: 句子,
              卫星列表: Object.freeze(
                项.卫星列表.map((卫星) =>
                  Object.freeze({
                    关系: 卫星.关系,
                    节点: Object.freeze({
                      类型: '句子' as const,
                      附带文本: `[${卫星.关系}${由本人说出 ? '，由本人说出口' : ''}] ${卫星.扩展方向}`,
                      小句列表: Object.freeze([]),
                    }),
                  }),
                ),
              ),
            }),
          )
        }
        return 修辞包裹表
      }),
    )

    let 新话语树 = 更新话语树(话语树, {
      任意节点: (节点, 原节点) => {
        let 包裹 = 修辞包裹表.get(原节点 as 句子节点)
        if (包裹 === undefined) return 节点
        return { ...包裹, 核心: 节点 }
      },
    })
    return { 形态: '中间表示', ir: { ...ir, 话语树: 新话语树 } }
  }
}

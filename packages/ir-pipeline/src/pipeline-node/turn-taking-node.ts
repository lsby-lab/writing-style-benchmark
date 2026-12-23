import { z } from 'zod'
import { 更新话语树, 遍历话语树, type 互动话步节点, type 话轮 } from '../model/ir/ir.js'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'
import { 建立编号表, 描述无效引用 } from '../tools/tools.js'

let 相邻对类型Schema = z.enum([
  '问候-回应',
  '提问-回答',
  '请求-应允或拒绝',
  '提议-接受或拒绝',
  '评价-赞同或反对',
  '告知-确认',
])

export let 话轮参数Schema = z
  .object({
    衔接倾向: z.enum(['紧接为主', '常有停顿', '常有抢话打断']),
    应答倾向: z.enum(['多为优先应答', '优先与非优先并存', '多为非优先应答']),
  })
  .strict()

export type 话轮参数 = z.infer<typeof 话轮参数Schema>

let 话轮决策Schema = z
  .object({
    话步决策: z
      .array(
        z
          .object({
            话步编号: z.string().trim().min(1),
            话轮分配: z.enum(['当前说话人指定下一位', '下一位自选', '当前说话人继续']),
            衔接: z.enum(['紧接', '停顿后接', '抢话打断']),
            相邻对位置: z.enum(['前件', '后件', '不成对']),
            相邻对类型: 相邻对类型Schema.nullable(),
            回应编号: z.string().trim().min(1).nullable(),
            应答倾向: z.enum(['优先应答', '非优先应答']).nullable(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 话轮节点为对话中的互动话步标注话轮转换与相邻对结构。
 * 理论基础：Sacks, Schegloff & Jefferson (1974) 话轮转换系统、Schegloff & Sacks (1973) 相邻对，
 * 以及 Pomerantz (1984) 优先/非优先应答结构。
 * 里面保存了衔接倾向、应答倾向参数以及模型调用器。
 * 可以通过它规划话轮交接并校验后件确实回应了更早出现的异方前件。
 */
export class 话轮节点 extends 流水线节点<话轮参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '话轮',
    依据: 'Sacks/Schegloff/Jefferson (1974) 话轮转换；Schegloff & Sacks (1973) 相邻对；Pomerantz (1984) 优先结构',
    解决的问题: '标注对话中谁接谁的话、怎么衔接，以及问答请求之间的相邻对与顺逆应答倾向',
    适用情形: '文本中有两个及以上发声者直接往来对话',
    输入: { 形态: '中间表示', 槽位: ['话语树'] },
    输出: { 形态: '中间表示', 槽位: ['话步话轮'] },
  }
  public override readonly 最多修复次数 = 2
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(话轮参数Schema, 原始参数)
    this.模型 = this.包装模型(模型)
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    return this.规划话轮(输入, [])
  }

  protected override 检查(_输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '中间表示') return ['产出形态必须为中间表示']
    if (产出.ir.话语树 === undefined) return ['缺少话语树']
    let 话步列表 = 遍历话语树(产出.ir.话语树, (节点): 节点 is 互动话步节点 => 节点.类型 === '互动话步')
    return 话步列表.some((话步) => 话步.话轮 === undefined) ? ['存在未标注话轮的互动话步'] : []
  }

  protected override async 修复(输入: 节点输入, _上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出> {
    return this.规划话轮(输入, 问题列表)
  }

  private async 规划话轮(输入: 节点输入, 修复意见: readonly string[]): Promise<节点产出> {
    let ir = this.要求中间表示(输入)
    if (ir.话语树 === undefined) throw new Error('话轮节点缺少话语树')
    let 话语树 = ir.话语树
    let 话步列表 = 遍历话语树(话语树, (节点): 节点 is 互动话步节点 => 节点.类型 === '互动话步')
    if (话步列表.length === 0) return { 形态: '中间表示', ir }

    let 编号表 = 建立编号表(话步列表, 'U')
    let 序号表 = new Map(话步列表.map((话步, 序号) => [话步, 序号]))
    let 摘要列表 = 话步列表.map((话步) => ({
      话步编号: 编号表.取编号(话步),
      说话方: 话步.发声者.名称,
      听话方: 话步.听话人?.名称 ?? null,
      内容摘要: this.描述话语节点摘要(话步.内容),
    }))

    let 提示 = [
      `任务摘要：${ir.任务摘要}`,
      `话轮参数：${JSON.stringify(this.参数)}`,
      `互动话步列表：${JSON.stringify(摘要列表)}`,
      `请为每一个话步编号（${编号表.全部编号.join('、')}）标注话轮分配、衔接与相邻对结构。`,
      '后件的回应编号必须指向更早出现的、另一方说出的同类前件；另一方的后件不能再被当作前件回应。找不到合适前件的话步填「不成对」，回应编号、相邻对类型与应答倾向填 null。',
      ...(修复意见.length === 0 ? [] : [`上次存在问题，请修正：${修复意见.join('；')}`]),
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(话轮决策Schema))}`,
    ].join('\n')

    let 话步话轮表 = await this.模型.调用JSON(
      '话轮规划',
      '你是会话分析专家（CA）。为互动话步标注话轮转换与相邻对。',
      提示,
      话轮决策Schema.transform((决策) => {
        let 结果表 = new Map<互动话步节点, 话轮>()
        let 问题: string[] = []
        let 前件类型 = new Map<互动话步节点, z.infer<typeof 相邻对类型Schema>>()
        for (let 项 of 决策.话步决策) {
          let 节点 = 编号表.编号到节点.get(项.话步编号)
          if (节点 !== undefined && 项.相邻对位置 === '前件' && 项.相邻对类型 !== null) {
            前件类型.set(节点, 项.相邻对类型)
          }
        }
        for (let 项 of 决策.话步决策) {
          let 话步 = 编号表.编号到节点.get(项.话步编号)
          if (话步 === undefined) {
            问题.push(描述无效引用('话步编号', 项.话步编号, '待处理的话步编号', 编号表.全部编号))
            continue
          }
          if (结果表.has(话步)) {
            问题.push(`重复的话轮决策：${项.话步编号}`)
            continue
          }
          let 回应目标 = 项.回应编号 === null ? null : (编号表.编号到节点.get(项.回应编号) ?? null)
          if (项.回应编号 !== null && 回应目标 === null) {
            问题.push(描述无效引用(`${项.话步编号} 的回应编号`, 项.回应编号, '话步编号', 编号表.全部编号))
            continue
          }
          if (项.相邻对位置 === '后件') {
            let 可回应 = 话步列表
              .slice(0, 序号表.get(话步) ?? 0)
              .filter((前) => 前.发声者.名称 !== 话步.发声者.名称 && 前件类型.has(前))
              .map((前) => `${编号表.取编号(前)}（${前件类型.get(前) ?? ''}）`)
            let 改法 =
              可回应.length === 0
                ? '前面没有另一方的前件，请改填「不成对」'
                : `可回应的前件：${可回应.join('、')}，类型须与所选前件一致；都不合适就改填「不成对」`
            if (回应目标 === null || 项.相邻对类型 === null || 项.应答倾向 === null) {
              问题.push(`${项.话步编号} 为后件，须填回应编号、相邻对类型与应答倾向`)
            } else {
              if ((序号表.get(回应目标) ?? Infinity) >= (序号表.get(话步) ?? -1)) {
                问题.push(`${项.话步编号} 的回应目标须在本话步之前`)
              }
              if (回应目标.发声者.名称 === 话步.发声者.名称)
                问题.push(`${项.话步编号} 与 ${项.回应编号 ?? ''} 是同一人说的，后件须回应另一方；${改法}`)
              if (前件类型.get(回应目标) !== 项.相邻对类型) {
                问题.push(`${项.话步编号} 的回应目标 ${项.回应编号 ?? ''} 不是「${项.相邻对类型}」的前件；${改法}`)
              }
            }
          }
          结果表.set(话步, {
            话轮分配: 项.话轮分配,
            衔接: 项.衔接,
            相邻对位置: 项.相邻对位置,
            相邻对类型: 项.相邻对类型,
            回应目标:
              回应目标 === null
                ? null
                : { 发声者名称: 回应目标.发声者.名称, 内容摘要: this.描述话语节点摘要(回应目标.内容) },
            应答倾向: 项.应答倾向,
          })
        }
        if (问题.length > 0) throw new Error(问题.join('；'))
        return 结果表
      }),
    )

    let 新话语树 = 更新话语树(话语树, {
      互动话步: (话步, 原节点) => ({ ...话步, 话轮: 话步话轮表.get(原节点) ?? 话步.话轮 }),
    })
    return { 形态: '中间表示', ir: { ...ir, 话语树: 新话语树 } }
  }
}

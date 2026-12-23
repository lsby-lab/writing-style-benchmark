import { z } from 'zod'
import { 更新话语树, type 句子节点, type 韵律封装 } from '../model/ir/ir.js'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'
import { 建立编号表, 描述无效引用 } from '../tools/tools.js'

export let 韵律参数Schema = z
  .object({
    发声者名称: z.string().trim().min(1),
    句长倾向: z.enum(['极短碎句', '短句为主', '长短交错', '绵密长句']),
    停顿节奏倾向: z.enum(['高频逗号急促', '短促句号利落', '反问感叹多', '波澜不惊']),
    音步偏好: z.enum(['双音节偶步对称', '自然均衡音步', '参差口语音步', '随语域自动']),
    典型句长区间: z.tuple([z.number().int().positive(), z.number().int().positive()]),
    语气助词补偿: z.enum(['禁用', '按需偶用', '口语常用']),
  })
  .strict()

export type 韵律参数 = z.infer<typeof 韵律参数Schema>

let 韵律决策Schema = z
  .object({
    句子决策: z
      .array(
        z
          .object({
            句子编号: z.string().trim().min(1),
            语调单位数: z.number().int().min(1).max(6),
            边界调型: z.enum(['延续调', '终结调']),
            音步策略: z.enum(['双音节偶步对称', '自然均衡音步', '参差口语音步']),
            句尾助词: z.string().trim().min(1).nullable(),
            目标字数区间: z.tuple([z.number().int().positive(), z.number().int().positive()]),
            结尾标点: z.enum(['。', '，', '.', '？', '！', '……', '']),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 韵律封装节点为整句设定隐性韵律切分、汉语音步、句尾语气词与标点边界。
 * 理论基础：Wallace Chafe (1988/1994) 隐性韵律与语调单位（Intonation Unit）理论
 * 与冯胜利 (2000/2018) 汉语韵律句法学（Prosodic Syntax）。
 * 里面保存了目标发声者名称、句长/音步/语气助词参数以及模型调用器。
 * 可以通过它规划韵律边界并校验句长区间合法性与语气助词禁用约束。
 */
export class 韵律封装节点 extends 流水线节点<韵律参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '韵律封装',
    依据: 'Wallace Chafe (1988/1994) 隐性韵律与语调单位；冯胜利 (2000/2018) 汉语韵律句法学',
    解决的问题: '控制每句的语调单位数量、停延调型、音步配比、句尾语气助词与结尾标点',
    适用情形: '需要严格控制长短句节奏、口语语气词补偿与标点风格时',
    输入: { 形态: '中间表示', 槽位: ['发声者们', '话语树'] },
    输出: { 形态: '中间表示', 槽位: ['句子韵律'] },
  }
  public override readonly 最多修复次数 = 2
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(韵律参数Schema, 原始参数)
    if (this.参数.典型句长区间[0] > this.参数.典型句长区间[1]) {
      throw new Error('典型句长区间无效：下限不能大于上限')
    }
    this.模型 = this.包装模型(模型)
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    return this.规划韵律(输入, [])
  }

  protected override 检查(_输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '中间表示') return ['产出形态必须为中间表示']
    if (产出.ir.话语树 === undefined) return ['缺少话语树']
    let 发声者 = this.查找发声者(产出.ir.发声者们, this.参数.发声者名称)
    let 目标句子 = this.收集话步句子(this.收集发声者话步(产出.ir.话语树, 发声者))

    let 问题: string[] = []
    for (let 句子 of 目标句子) {
      let 项 = 句子.韵律封装
      if (项 === undefined) {
        问题.push('存在未标注韵律封装的句子')
        continue
      }
      if (项.目标字数区间[0] > 项.目标字数区间[1]) 问题.push('目标字数区间下限不得大于上限')
      if (this.参数.语气助词补偿 === '禁用' && 项.句尾助词 !== null) 问题.push('语气助词补偿已禁用，句尾助词须为 null')
    }
    return 问题
  }

  protected override async 修复(输入: 节点输入, _上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出> {
    return this.规划韵律(输入, 问题列表)
  }

  private async 规划韵律(输入: 节点输入, 修复意见: readonly string[]): Promise<节点产出> {
    let ir = this.要求中间表示(输入)
    if (ir.话语树 === undefined) throw new Error('韵律封装节点缺少话语树')
    let 发声者 = this.查找发声者(ir.发声者们, this.参数.发声者名称)
    let 话语树 = ir.话语树
    let 目标句子 = this.收集话步句子(this.收集发声者话步(话语树, 发声者))
    if (目标句子.length === 0) return { 形态: '中间表示', ir }

    let 编号表 = 建立编号表(目标句子, 'S')
    let 提示 = [
      `任务摘要：${ir.任务摘要}`,
      `发声者：${发声者.名称}（${发声者.描述}，说话方式：${发声者.说话方式 ?? '无'}）`,
      `韵律参数：${JSON.stringify(this.参数)}`,
      `待标注句子：${JSON.stringify(目标句子.map((句子) => ({ 句子编号: 编号表.取编号(句子), 内容摘要: this.描述句子摘要(句子), 言语行为: 句子.言语行为 ?? null })))}`,
      `请为每一个句子编号（${编号表.全部编号.join('、')}）设定语调单位、音步与结尾标点。`,
      ...(this.参数.语气助词补偿 === '禁用' ? ['已禁用语气助词补偿，句尾助词必须填 null。'] : []),
      ...(修复意见.length === 0 ? [] : [`上次存在问题，请修正：${修复意见.join('；')}`]),
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(韵律决策Schema))}`,
    ].join('\n')

    let 句子韵律表 = await this.模型.调用JSON(
      '韵律封装规划',
      '你是汉语韵律句法规划器（Chafe & 冯胜利）。为每句完整话语决定语调单位、音步与标点。',
      提示,
      韵律决策Schema.transform((决策) => {
        let 句子韵律表 = new Map<句子节点, 韵律封装>()
        for (let 项 of 决策.句子决策) {
          let 句子 = 编号表.编号到节点.get(项.句子编号)
          if (句子 === undefined)
            throw new Error(描述无效引用('句子编号', 项.句子编号, '待处理的句子编号', 编号表.全部编号))
          句子韵律表.set(
            句子,
            Object.freeze({
              语调单位数: 项.语调单位数,
              边界调型: 项.边界调型,
              音步策略: 项.音步策略,
              句尾助词: 项.句尾助词,
              目标字数区间: Object.freeze([...项.目标字数区间] as [number, number]),
              结尾标点: 项.结尾标点,
            }),
          )
        }
        return 句子韵律表
      }),
    )

    let 新话语树 = 更新话语树(话语树, {
      句子: (句子, 原节点) => ({ ...句子, 韵律封装: 句子韵律表.get(原节点) ?? 句子.韵律封装 }),
    })
    return { 形态: '中间表示', ir: { ...ir, 话语树: 新话语树 } }
  }
}

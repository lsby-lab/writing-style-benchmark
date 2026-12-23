import { z } from 'zod'
import { 获得命题语义, type 小句节点, type 话语实体 } from '../model/ir/ir.js'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'
import { 建立编号表 } from '../tools/tools.js'

export let 词汇映射参数Schema = z
  .object({
    发声者名称: z.string().trim().min(1),
    语域倾向: z.enum(['口语日常', '平实白话', '书面雅致', '专业冷静']),
    虚词密度倾向: z.enum(['极低', '偏低', '适中', '偏高']),
  })
  .strict()

export type 词汇映射参数 = z.infer<typeof 词汇映射参数Schema>

let 词汇映射决策Schema = z
  .object({
    小句决策: z
      .array(
        z
          .object({
            小句编号: z.string().trim().min(1),
            谓词目标词: z.string().trim().min(1).nullable(),
            实体词替换: z.array(
              z.object({ 原概念: z.string().trim().min(1), 目标词: z.string().trim().min(1) }).strict(),
            ),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 词汇映射节点将小句中的抽象谓词与实体概念映射为符合口吻的中文表层词项。
 * 理论基础：NLG 词汇化（Lexicalization）与指称表达式选择（Referring Expression Selection）。
 * 里面保存了目标发声者名称、语域与虚词密度参数，以及模型调用器。
 * 可以通过它为小句谓词与论元实体选定具体用词并校验覆盖完整性。
 */
export class 词汇映射节点 extends 流水线节点<词汇映射参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '词汇映射',
    依据: 'NLG 词汇化（Lexicalization）与指称表达式选择',
    解决的问题: '把小句里的抽象谓词和实体概念落地为符合发声者口吻的中文词项',
    适用情形: '需要严格控制口语/书面语选词风格、特定称谓或用词质感',
    输入: { 形态: '中间表示', 槽位: ['发声者们', '话语树'] },
    输出: { 形态: '中间表示', 槽位: ['小句词汇'] },
  }
  public override readonly 最多修复次数 = 2
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(词汇映射参数Schema, 原始参数)
    this.模型 = 模型
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    return this.规划词汇(输入, [])
  }

  protected override 检查(输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '中间表示') return ['产出形态必须为中间表示']
    let ir = this.要求中间表示(输入)
    if (ir.话语树 === undefined) return ['缺少话语树']
    let 发声者 = this.查找发声者(ir.发声者们, this.参数.发声者名称)
    let 目标小句 = this.收集句子小句(this.收集话步句子(this.收集发声者话步(ir.话语树, 发声者)))
    let 表 = 产出.增量.补丁?.小句词汇表
    if (表 === undefined) return ['未生成小句词汇表']
    return 目标小句.some((小句) => 表.has(小句) === false) ? ['存在未完成词汇映射的小句'] : []
  }

  protected override async 修复(输入: 节点输入, _上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出> {
    return this.规划词汇(输入, 问题列表)
  }

  private async 规划词汇(输入: 节点输入, 修复意见: readonly string[]): Promise<节点产出> {
    let ir = this.要求中间表示(输入)
    if (ir.话语树 === undefined) throw new Error('词汇映射节点缺少话语树')
    let 发声者 = this.查找发声者(ir.发声者们, this.参数.发声者名称)
    let 目标小句 = this.收集句子小句(this.收集话步句子(this.收集发声者话步(ir.话语树, 发声者)))
    let 小句词汇表 = new Map<
      小句节点,
      Readonly<{ 谓词目标词: string | null; 论元词表: ReadonlyMap<话语实体, string> }>
    >()
    if (目标小句.length === 0) return { 形态: '中间表示', 增量: { 补丁: { 小句词汇表 } } }

    let 编号表 = 建立编号表(目标小句, 'C')
    let 提示 = [
      `任务摘要：${ir.任务摘要}`,
      `发声者：${发声者.名称}（${发声者.描述}，说话方式：${发声者.说话方式 ?? '无'}）`,
      `词汇映射参数：${JSON.stringify(this.参数)}`,
      `待选词小句：${JSON.stringify(
        目标小句.map((小句) => ({
          小句编号: 编号表.取编号(小句),
          原谓词: 获得命题语义(小句.命题).谓词,
          语义摘要: this.描述小句摘要(小句),
          涉及实体: Object.values(小句.论元实现表).map((项) => 项.实体.概念原型),
        })),
      )}`,
      `请为每一个小句编号（${编号表.全部编号.join('、')}）选定谓词目标词与实体替换词。`,
      ...(修复意见.length === 0 ? [] : [`上次存在问题，请修正：${修复意见.join('；')}`]),
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(词汇映射决策Schema))}`,
    ].join('\n')

    await this.模型.调用JSON(
      '词汇映射规划',
      '你是词汇映射规划器。按语域、口吻与评价为小句谓词与实体选择中文词项。',
      提示,
      词汇映射决策Schema.transform((决策) => {
        for (let 项 of 决策.小句决策) {
          let 小句 = 编号表.编号到节点.get(项.小句编号)
          if (小句 === undefined) throw new Error(`未知小句编号：${项.小句编号}`)
          let 论元词表 = new Map<话语实体, string>()
          for (let 替换 of 项.实体词替换) {
            let 匹配 = Object.values(小句.论元实现表).find((实现) => 实现.实体.概念原型 === 替换.原概念)?.实体
            if (匹配 !== undefined) 论元词表.set(匹配, 替换.目标词)
          }
          小句词汇表.set(小句, Object.freeze({ 谓词目标词: 项.谓词目标词, 论元词表 }))
        }
        return 小句词汇表
      }),
    )

    return { 形态: '中间表示', 增量: { 补丁: { 小句词汇表 } } }
  }
}

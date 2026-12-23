import { z } from 'zod'
import { 更新话语树, type 互动话步节点, type 言语呈现方式 } from '../model/ir/ir.js'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'
import { 建立编号表, 描述无效引用 } from '../tools/tools.js'

let 呈现方式Schema = z.enum([
  '叙述者概述',
  '叙述者转述言语行为',
  '间接引语',
  '自由间接引语',
  '直接引语',
  '自由直接引语',
])

export let 言语呈现参数Schema = z
  .object({
    发声者名称: z.string().trim().min(1),
    主要呈现方式: 呈现方式Schema,
    变化幅度: z.enum(['始终如一', '偶有变化', '随轻重变化']),
  })
  .strict()

export type 言语呈现参数 = z.infer<typeof 言语呈现参数Schema>

let 言语呈现决策Schema = z
  .object({
    话步决策: z.array(z.object({ 话步编号: z.string().trim().min(1), 呈现方式: 呈现方式Schema }).strict()).min(1),
  })
  .strict()

/**
 * 言语呈现节点决定叙述者转述人物话语时介入的尺度。
 * 理论基础：Leech & Short《Style in Fiction》的言语与思想呈现尺度（Speech & Thought Presentation）。
 * 里面保存了目标人物发声者名称、呈现风格参数以及模型调用器。
 * 可以通过它为目标人物的话步标注呈现方式，并在无叙述者时强制约束为自由直接引语。
 */
export class 言语呈现节点 extends 流水线节点<言语呈现参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '言语呈现',
    依据: 'Leech & Short《Style in Fiction》言语与思想呈现尺度',
    解决的问题: '人物的话是原样引出，还是由叙述者转述、概括，叙述者介入多少',
    适用情形: '文本既有叙述者又有人物开口说话',
    输入: { 形态: '中间表示', 槽位: ['发声者们', '话语树'] },
    输出: { 形态: '中间表示', 槽位: ['话步呈现'] },
    适用发声者类别: ['人物'],
  }
  public override readonly 最多修复次数 = 2
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(言语呈现参数Schema, 原始参数)
    this.模型 = this.包装模型(模型)
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    return this.规划呈现(输入, [])
  }

  protected override 检查(_输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '中间表示') return ['产出形态必须为中间表示']
    if (产出.ir.话语树 === undefined) return ['缺少话语树']
    let 发声者 = this.查找发声者(产出.ir.发声者们, this.参数.发声者名称)
    let 目标话步 = this.收集发声者话步(产出.ir.话语树, 发声者)
    return 目标话步.some((话步) => 话步.言语呈现 === undefined) ? ['存在未标注呈现方式的人物话步'] : []
  }

  protected override async 修复(输入: 节点输入, _上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出> {
    return this.规划呈现(输入, 问题列表)
  }

  private async 规划呈现(输入: 节点输入, 修复意见: readonly string[]): Promise<节点产出> {
    let ir = this.要求中间表示(输入)
    if (ir.话语树 === undefined) throw new Error('言语呈现节点缺少话语树')
    let 发声者 = this.查找发声者(ir.发声者们, this.参数.发声者名称)
    if (发声者.类别 !== '人物') throw new Error(`言语呈现只能作用于人物发声者，当前为：${发声者.类别}`)

    let 话语树 = ir.话语树
    let 目标话步 = this.收集发声者话步(话语树, 发声者)
    if (目标话步.length === 0) return { 形态: '中间表示', ir }

    let 有叙述者 = ir.发声者们.some((者) => 者.类别 === '叙述者')
    if (有叙述者 === false) {
      let 目标话步集 = new Set(目标话步)
      let 新话语树 = 更新话语树(话语树, {
        互动话步: (话步, 原节点) => ({ ...话步, 言语呈现: 目标话步集.has(原节点) ? '自由直接引语' : 话步.言语呈现 }),
      })
      return { 形态: '中间表示', ir: { ...ir, 话语树: 新话语树 } }
    }

    let 编号表 = 建立编号表(目标话步, 'U')
    let 摘要列表 = 目标话步.map((话步) => ({
      话步编号: 编号表.取编号(话步),
      内容摘要: this.描述话语节点摘要(话步.内容),
      已有话轮: 话步.话轮 ?? null,
    }))

    let 提示 = [
      `任务摘要：${ir.任务摘要}`,
      `发声者：${发声者.名称}（${发声者.描述}）`,
      `言语呈现参数：${JSON.stringify(this.参数)}`,
      `待标注话步列表：${JSON.stringify(摘要列表)}`,
      `请为每一个话步编号（${编号表.全部编号.join('、')}）选择呈现方式。`,
      ...(修复意见.length === 0 ? [] : [`上次存在问题，请修正：${修复意见.join('；')}`]),
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(言语呈现决策Schema))}`,
    ].join('\n')

    let 话步呈现表 = await this.模型.调用JSON(
      '言语呈现规划',
      '你是言语与思想呈现规划器（Leech & Short）。为人物话步选择叙述者介入尺度。',
      提示,
      言语呈现决策Schema.transform((决策) => {
        let 话步呈现表 = new Map<互动话步节点, 言语呈现方式>()
        for (let 项 of 决策.话步决策) {
          let 话步 = 编号表.编号到节点.get(项.话步编号)
          if (话步 === undefined)
            throw new Error(描述无效引用('话步编号', 项.话步编号, '待处理的话步编号', 编号表.全部编号))
          话步呈现表.set(话步, 项.呈现方式)
        }
        return 话步呈现表
      }),
    )

    let 新话语树 = 更新话语树(话语树, {
      互动话步: (话步, 原节点) => ({ ...话步, 言语呈现: 话步呈现表.get(原节点) ?? 话步.言语呈现 }),
    })
    return { 形态: '中间表示', ir: { ...ir, 话语树: 新话语树 } }
  }
}

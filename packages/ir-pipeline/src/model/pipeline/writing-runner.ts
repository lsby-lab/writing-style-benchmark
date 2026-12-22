import { z } from 'zod'
import { 正文候选, 正文结构Schema } from '../ir/body-candidate.js'
import type { 写作IR } from '../ir/ir.js'
import type { 发声者 } from '../ir/speaker.js'
import { 创建篇幅检查, 统计字数, type 渲染前检查 } from '../render/pre-render-checks.js'
import { 构造渲染提示, type 可渲染IR } from '../render/render-manifest.js'
import { JSON模型调用器, type 模型调用记录, type 模型连接参数 } from '../runtime/json-model-caller.js'
import { 流水线执行器, type 节点执行记录 } from './pipeline-executor.js'
import type { 节点传输数据, 边传输数据 } from './pipeline-graph.js'
import { 规划流水线 } from './pipeline-planner.js'
import { 规划修复流水线 } from './repair-planner.js'

let 运行选项Schema = z
  .object({
    规划温度: z.number().min(0).max(2).default(0.65),
    推导温度: z.number().min(0).max(2).default(0.3),
    渲染温度: z.number().min(0).max(2).default(0.65),
    每步最多尝试: z.number().int().min(1).max(10).default(4),
    最多细化轮数: z.number().int().min(0).max(10).default(5),
    内容最多重做: z.number().int().min(0).max(5).default(2),
    篇幅容差: z.number().min(0).max(1).default(0.2),
    最多修复轮数: z.number().int().min(0).max(3).default(1),
  })
  .strict()

export type 写作选项 = z.input<typeof 运行选项Schema>

export type 写作结果 = Readonly<{
  正文: string
  任务摘要: string
  发声者列表: readonly 发声者[]
  思路列表: readonly string[]
  流水线: Readonly<{ 节点列表: 节点传输数据[]; 边列表: 边传输数据[] }>
  修复列表: readonly 修复记录[]
  /** 交给成文步骤的完整提示。 */
  成文提示: string
  最终IR: 写作IR
  节点记录: readonly 节点执行记录[]
  调用记录: readonly 模型调用记录[]
  操作轨迹: readonly string[]
  总耗时毫秒: number
}>

export type 修复记录 = Readonly<{
  问题列表: readonly string[]
  思路: string
  流水线: Readonly<{ 节点列表: 节点传输数据[]; 边列表: 边传输数据[] }>
}>

function 要求可渲染(ir: 写作IR): 可渲染IR {
  let { 内容, 讲述 } = ir
  if (内容 === undefined || 讲述 === undefined) throw new Error('渲染节点的上游缺少内容或讲述')
  return { ...ir, 内容, 讲述 }
}

/**
 * 写作运行器只接收一段自然语言任务：先由模型规划流水线（发声者、理论、顺序与参数），
 * 程序检查通过后按图执行各理论，最后由渲染节点把中间表示写成正文。
 */
export class 写作运行器 {
  private readonly 模型连接: 模型连接参数
  private readonly 选项: z.output<typeof 运行选项Schema>

  public constructor(模型连接: 模型连接参数, 选项?: 写作选项) {
    this.模型连接 = 模型连接
    this.选项 = 运行选项Schema.parse(选项 ?? {})
  }

  public async 运行(任务: string): Promise<写作结果> {
    if (任务.trim() === '') throw new Error('写作任务不能为空')
    let 开始时间 = Date.now()
    let 模型 = new JSON模型调用器(this.模型连接, { 温度: this.选项.推导温度, 最多轮次: this.选项.每步最多尝试 })

    let 计划 = await 规划流水线({ 模型, 任务, 温度: this.选项.规划温度, 最多细化轮数: this.选项.最多细化轮数 })
    let 执行器 = new 流水线执行器({ 图: 计划.图, 模型, 内容最多重做: this.选项.内容最多重做 })
    let ir = 要求可渲染(await 执行器.执行({ 任务摘要: 计划.任务摘要, 发声者: 计划.发声者 }))
    let 讲述 = ir.讲述
    let 节点记录 = [...执行器.获得记录()]

    let 渲染节点 = 计划.图.获得渲染节点()
    let 排版 = { 输出标题: 渲染节点.参数.输出标题, 段落分隔符: '\n\n' }
    let 检查列表: readonly 渲染前检查[] = [创建篇幅检查(this.选项.篇幅容差)]
    let 修复列表: 修复记录[] = []
    let 检查记录: string[] = []
    let 渲染提示: string
    for (let 轮 = 0; ; 轮++) {
      let 成文ir = { ...ir, 发声者: ir.发声者.投影('成文') }
      渲染提示 = 构造渲染提示(成文ir, 渲染节点.参数)
      let 当前ir = 成文ir
      let 当前提示 = 渲染提示
      let 结果列表 = await Promise.all(检查列表.map((检查) => 检查.执行({ ir: 当前ir, 模型, 渲染提示: 当前提示 })))
      检查记录.push(...结果列表.map((结果) => 结果.记录))
      let 问题列表 = 结果列表.flatMap((结果) => 结果.问题列表)
      if (问题列表.length === 0 || 轮 >= this.选项.最多修复轮数) break
      let 修复 = await 规划修复流水线({
        模型,
        任务,
        ir,
        原流水线: 计划.图.导出快照(),
        问题列表,
        温度: this.选项.规划温度,
      })
      let 修复执行器 = new 流水线执行器({ 图: 修复.图, 模型, 内容最多重做: 0 })
      ir = 要求可渲染(await 修复执行器.执行(ir))
      节点记录.push(...修复执行器.获得记录())
      修复列表.push({ 问题列表, 思路: 修复.思路, 流水线: 修复.图.导出快照() })
    }

    let 候选 = await 模型.调用JSON(
      '成文',
      '你是受限表层写作者，依据讲述计划与各项标注写出正文。',
      渲染提示,
      正文结构Schema.transform((结构) => new 正文候选({ 结构, 话语: 讲述.获得话语(), ...排版 })),
      { 温度: this.选项.渲染温度 },
    )

    let 正文 = 候选.获得正文()
    检查记录.push(
      `成文实际：${String(
        统计字数(
          候选
            .获得结构()
            .片段列表.map((片段) => 片段.正文)
            .join(''),
        ),
      )} 字`,
    )
    let 调用记录 = 模型.获得记录()
    return {
      正文,
      任务摘要: 计划.任务摘要,
      发声者列表: 计划.发声者.获得列表(),
      思路列表: 计划.思路列表,
      流水线: 计划.图.导出快照(),
      修复列表,
      成文提示: 渲染提示,
      最终IR: ir,
      节点记录,
      调用记录,
      操作轨迹: [
        ...调用记录.map((项) =>
          项.校验错误 === null
            ? `${项.阶段}：完成（${String(项.耗时毫秒)}ms）`
            : `${项.阶段}：第 ${String(项.轮次)} 次未通过校验，已要求修正`,
        ),
        ...检查记录,
      ],
      总耗时毫秒: Date.now() - 开始时间,
    }
  }
}

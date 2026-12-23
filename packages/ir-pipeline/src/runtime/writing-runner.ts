import { z } from 'zod'
import type { 写作IR } from '../model/ir/ir.js'
import type { 冲突裁决, 冲突裁决器, 合并冲突 } from '../model/ir/json-merge.js'
import type { 流水线 } from '../model/pipeline/pipeline.js'
import { JSON模型调用器, type 模型对话记录, type 模型连接参数 } from './json-model-caller.js'
import { 节点注册表 } from './node-registry.js'
import { 流水线规划器 } from './pipeline-planner.js'

let 运行选项Schema = z
  .object({
    规划温度: z.number().min(0).max(2).default(0.6),
    执行温度: z.number().min(0).max(2).default(0.35),
    质检温度: z.number().min(0).max(2).default(0.2),
    每步最多尝试: z.number().int().min(1).max(10).default(4),
    最多质检修复轮数: z.number().int().min(0).max(5).default(2),
    共享会话: z.boolean().default(false),
  })
  .strict()

export type 写作运行选项 = z.input<typeof 运行选项Schema>

let 质检结果Schema = z
  .object({
    是否搭配: z.boolean().describe('产出的文章是否与用户最初布置的写作任务在内容、口吻、人设与要求上相符'),
    修改意见: z.array(z.string().trim().min(1)).describe('若不搭配，列出具体的修改建议；搭配时填 []'),
  })
  .strict()

let 冲突裁决Schema = z
  .object({
    裁决列表: z.array(
      z.union([
        z.object({ 路径文本: z.string(), 决策: z.literal('取甲') }).strict(),
        z.object({ 路径文本: z.string(), 决策: z.literal('取乙') }).strict(),
        z.object({ 路径文本: z.string(), 决策: z.literal('自定义'), 自定义值: z.unknown() }).strict(),
      ]),
    ),
  })
  .strict()

export type 写作进度快照 = Readonly<{
  状态: '运行中' | '成功' | '失败'
  总耗时毫秒: number
  质检修复次数: number
  当前IR: 写作IR | null
  对话列表: readonly 模型对话记录[]
  最新对话?: 模型对话记录 | undefined
  错误信息?: string | undefined
}>

export type 写作运行结果 = Readonly<{
  正文: string
  最终IR: 写作IR | null
  质检修复次数: number
  调用记录: readonly 模型对话记录[]
  总耗时毫秒: number
}>

/**
 * 写作运行器是整套受控写作系统的顶层编排入口。
 * 里面组合了模型连接参数与质检修复轮数配置。
 * 可以通过它完成“AI 组图 -> 执行流水线 -> AI 质检 -> 不合格时局部修复再重审”的完整闭环。
 */
export class 写作运行器 {
  private readonly 连接: 模型连接参数
  private readonly 选项: z.output<typeof 运行选项Schema>
  private readonly 注册表 = new 节点注册表()

  public constructor(连接: 模型连接参数, 选项?: 写作运行选项) {
    this.连接 = 连接
    this.选项 = 运行选项Schema.parse(选项 ?? {})
  }

  public async 运行(任务: string, 进度回调?: (快照: 写作进度快照) => void): Promise<写作运行结果> {
    if (任务.trim() === '') throw new Error('写作任务不能为空')
    let 开始 = Date.now()
    let 输出日志 = this.连接.日志 ?? ((信息: string): void => console.error(信息))
    let 共享客户端 = JSON模型调用器.创建客户端(this.连接)
    let 下一个序号 = 1
    let 分配序号 = (): number => 下一个序号++
    let 全部对话 = new Map<number, 模型对话记录>()
    let 渲染前IR: 写作IR | null = null
    let 质检修复次数 = 0

    let 排序对话列表 = (): readonly 模型对话记录[] =>
      Object.freeze([...全部对话.values()].sort((甲, 乙) => 甲.序号 - 乙.序号))

    let 推送快照 = (状态: 写作进度快照['状态'], 最新对话?: 模型对话记录, 错误信息?: string): void => {
      if (进度回调 === undefined) return
      进度回调({
        状态,
        总耗时毫秒: Date.now() - 开始,
        质检修复次数,
        当前IR: 渲染前IR,
        对话列表: 排序对话列表(),
        ...(最新对话 === undefined ? {} : { 最新对话 }),
        ...(错误信息 === undefined ? {} : { 错误信息 }),
      })
    }

    let 对话更新回调 = (对话: 模型对话记录): void => {
      全部对话.set(对话.序号, 对话)
      推送快照('运行中', 对话)
    }

    let 会话种子 = new JSON模型调用器(this.连接, {
      温度: this.选项.执行温度,
      最多轮次: this.选项.每步最多尝试,
      客户端: 共享客户端,
      对话更新回调,
      分配序号,
    })
    let 共享会话 = this.选项.共享会话
      ? 会话种子.创建会话(
          '流水线共享对话',
          '你是受控写作流水线的协同专家。我们将按拓扑顺序依次完成流水线规划、世界构建、叙事大纲、话步与各表达层标注及最终成文；请严格遵守每一步的角色要求与 JSON 协议，并保持上下文连贯。',
        )
      : undefined

    let 规划模型 = new JSON模型调用器(this.连接, {
      温度: this.选项.规划温度,
      最多轮次: this.选项.每步最多尝试,
      客户端: 共享客户端,
      对话更新回调,
      分配序号,
      共享会话,
    })
    let 节点模型 = new JSON模型调用器(this.连接, {
      温度: this.选项.执行温度,
      最多轮次: this.选项.每步最多尝试,
      客户端: 共享客户端,
      对话更新回调,
      分配序号,
      共享会话,
    })
    let 质检模型 = new JSON模型调用器(this.连接, {
      温度: this.选项.质检温度,
      最多轮次: this.选项.每步最多尝试,
      客户端: 共享客户端,
      对话更新回调,
      分配序号,
      共享会话,
    })

    try {
      let 规划器 = new 流水线规划器(this.注册表, 规划模型, 节点模型)
      let 裁决器 = this.创建冲突裁决器(质检模型, 输出日志)
      输出日志('[流水线] 开始规划首轮流水线')
      let 首轮流水线 = await 规划器.规划首轮流水线(任务)
      输出日志(`[流水线] 首轮规划完成（共 ${String(首轮流水线.获得拓扑序().length)} 个节点），开始执行`)
      let 首轮结果 = await this.执行并取唯一文本(首轮流水线, { 形态: '自然语言', 文本: 任务 }, 裁决器)
      let 正文 = 首轮结果.正文
      渲染前IR = 首轮结果.渲染前IR
      推送快照('运行中')

      for (let 轮 = 0; 轮 < this.选项.最多质检修复轮数; 轮++) {
        输出日志(`[流水线] 开始第 ${String(轮 + 1)} 轮成文质检`)
        let 质检 = await this.执行质检(质检模型, 任务, 正文)
        if (质检.是否搭配 || 渲染前IR === null) {
          输出日志('[流水线] 成文质检通过')
          break
        }

        输出日志(`[流水线] 质检未通过（${String(质检.修改意见.length)} 条意见），开始局部修复`)
        let 修复流水线 = await 规划器.规划修复流水线({
          任务,
          渲染前IR,
          修改意见: 质检.修改意见.length > 0 ? 质检.修改意见 : ['产出文章与原始任务要求不够贴合，请优化表达与成文'],
        })
        let 修复结果 = await this.执行并取唯一文本(修复流水线, { 形态: '中间表示', ir: 渲染前IR }, 裁决器)
        正文 = 修复结果.正文
        渲染前IR = 修复结果.渲染前IR
        质检修复次数++
        推送快照('运行中')
      }

      let 总耗时毫秒 = Date.now() - 开始
      输出日志(`[流水线] 运行完成，总耗时 ${(总耗时毫秒 / 1000).toFixed(1)}s，质检修复 ${String(质检修复次数)} 次`)
      推送快照('成功')
      return { 正文, 最终IR: 渲染前IR, 质检修复次数, 调用记录: 排序对话列表(), 总耗时毫秒 }
    } catch (错误) {
      推送快照('失败', undefined, 错误 instanceof Error ? 错误.message : String(错误))
      throw 错误
    }
  }

  private 创建冲突裁决器(模型: JSON模型调用器, 输出日志: (信息: string) => void): 冲突裁决器 {
    return async (冲突列表: readonly 合并冲突[]): Promise<readonly 冲突裁决[]> => {
      输出日志(`[流水线] 分支汇合发现 ${String(冲突列表.length)} 处写入冲突，调用 AI 局部裁决`)
      let 结果 = await 模型.调用JSON(
        '合并冲突裁决',
        '你是写作中间表示（IR）的三方合并冲突裁决员。请针对每一条冲突路径，比较基线值、甲值和乙值，仅输出裁决方案（取甲、取乙或给出融合后的自定义值），不要输出整棵树。',
        [
          '## 冲突列表',
          JSON.stringify(
            冲突列表.map((项) => ({ 路径文本: 项.路径文本, 基线值: 项.基线值, 甲值: 项.甲值, 乙值: 项.乙值 })),
          ),
          '',
          `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(冲突裁决Schema))}`,
        ].join('\n'),
        冲突裁决Schema,
      )
      return 结果.裁决列表
    }
  }

  private async 执行并取唯一文本(
    流水线实例: 流水线,
    输入: { 形态: '自然语言'; 文本: string } | { 形态: '中间表示'; ir: 写作IR },
    裁决器: 冲突裁决器,
  ): Promise<{ 正文: string; 渲染前IR: 写作IR | null }> {
    let 结果 = await 流水线实例.执行(输入, 裁决器, this.选项.共享会话)
    let 出口们 = 流水线实例.获得出口节点名列表()
    let 唯一出口 = 出口们[0]
    let 产出 = 唯一出口 === undefined ? undefined : 结果.出口产出表.get(唯一出口)
    if (产出?.形态 !== '自然语言') {
      throw new Error('流水线出口节点未产出自然语言文本')
    }
    return { 正文: 产出.文本, 渲染前IR: 结果.最终IR }
  }

  private async 执行质检(
    质检模型: JSON模型调用器,
    任务: string,
    正文: string,
  ): Promise<z.infer<typeof 质检结果Schema>> {
    return 质检模型.调用JSON(
      '成文质检',
      '你是严格的文章质检员，负责判断生成的文章是否忠实、贴合地完成了用户的原始写作任务。',
      [
        '## 原始写作任务',
        任务,
        '',
        '## 产出的文章',
        正文,
        '',
        '请判断产出的文章是否与原始任务搭配；若不搭配，给出具体可执行的修改意见。',
        `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(质检结果Schema))}`,
      ].join('\n'),
      质检结果Schema,
    )
  }
}

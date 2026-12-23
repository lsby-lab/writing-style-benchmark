import { z } from 'zod'
import type { 写作IR } from '../model/ir/ir.js'
import type { 冲突裁决, 冲突裁决器, 合并冲突 } from '../model/ir/json-merge.js'
import type { 流水线, 流水线初始输入, 流水线执行回调, 流水线边, 节点完成记录 } from '../model/pipeline/pipeline.js'
import { JSON模型调用器, type 模型对话会话, type 模型对话记录, type 模型来源 } from './json-model-caller.js'
import { 节点注册表 } from './node-registry.js'
import { 流水线规划器 } from './pipeline-planner.js'

let 运行选项Schema = z
  .object({
    规划温度: z.number().min(0).max(2).default(0.6),
    执行温度: z.number().min(0).max(2).default(0.35),
    裁决温度: z.number().min(0).max(2).default(0.2),
    每步最多尝试: z.number().int().min(1).max(10).default(4),
  })
  .strict()

export type 写作运行选项 = z.input<typeof 运行选项Schema>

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

export type 流程节点进度 = Readonly<{
  名称: string
  类型: string
  /** 这一步解决什么问题，取自节点说明书。 */
  用途: string
  参数: unknown
  状态: '等待' | '运行中' | '完成' | '失败'
  /** 开始至完成（或失败）的耗时；未结束时为 null。 */
  耗时毫秒: number | null
}>

/** 规划出的流程图与每一步的进度；节点按执行先后排列。 */
export type 写作流程 = Readonly<{ 节点列表: readonly 流程节点进度[]; 边列表: readonly 流水线边[] }>

export type 写作进度快照 = Readonly<{
  状态: '运行中' | '成功' | '失败'
  总耗时毫秒: number
  当前IR: 写作IR | null
  /** 流水线尚未规划好时为 null。 */
  流程: 写作流程 | null
  对话列表: readonly 模型对话记录[]
  最新对话?: 模型对话记录 | undefined
  /** 刚完成的节点；序号按完成先后递增。 */
  最新节点?: (节点完成记录 & Readonly<{ 序号: number }>) | undefined
  错误信息?: string | undefined
}>

export type 写作运行结果 = Readonly<{
  正文: string
  /** 与正文对应的中间表示；正文不是由中间表示直接写成时为 null。 */
  最终IR: 写作IR | null
  调用记录: readonly 模型对话记录[]
  总耗时毫秒: number
}>

/** 用户接着上一次的结果继续提要求时，上一次留下的正文与中间表示。 */
export type 上次写作 = Pick<写作运行结果, '正文' | '最终IR'>

/**
 * 写作运行器是整套受控写作系统的顶层编排入口。
 * 里面组合了模型来源（模型接口，或由调用方逐步作答）与各步温度、重试次数配置。
 * 可以通过它让 AI 按用户的话规划流水线并执行得到正文；带上上一次的结果，就能接着提意见修改。
 */
export class 写作运行器 {
  private readonly 来源: 模型来源
  private readonly 选项: z.output<typeof 运行选项Schema>
  private readonly 注册表 = new 节点注册表()

  public constructor(来源: 模型来源, 选项?: 写作运行选项) {
    this.来源 = 来源
    this.选项 = 运行选项Schema.parse(选项 ?? {})
  }

  public async 运行(任务: string, 进度回调?: (快照: 写作进度快照) => void, 上次?: 上次写作): Promise<写作运行结果> {
    if (任务.trim() === '') throw new Error('写作任务不能为空')
    let 开始 = Date.now()
    let 输出日志 = this.来源.日志 ?? ((信息: string): void => console.error(信息))
    let 共享客户端 = '作答' in this.来源 ? undefined : JSON模型调用器.创建客户端(this.来源)
    let 下一个序号 = 1
    let 分配序号 = (): number => 下一个序号++
    let 全部对话 = new Map<number, 模型对话记录>()
    let 最终IR: 写作IR | null = null
    let 流程: 写作流程 | null = null
    let 当前步骤: { 名称: string; 开始: number } | null = null

    let 排序对话列表 = (): readonly 模型对话记录[] =>
      Object.freeze([...全部对话.values()].sort((甲, 乙) => 甲.序号 - 乙.序号))

    let 错误信息: string | undefined
    let 推送快照 = (状态: 写作进度快照['状态'], 最新: Pick<写作进度快照, '最新对话' | '最新节点'> = {}): void => {
      if (进度回调 === undefined) return
      进度回调({
        状态,
        总耗时毫秒: Date.now() - 开始,
        当前IR: 最终IR,
        流程,
        对话列表: 排序对话列表(),
        ...最新,
        ...(错误信息 === undefined ? {} : { 错误信息 }),
      })
    }

    let 更新步骤 = (名称: string, 变化: Partial<流程节点进度>): void => {
      if (流程 === null) return
      流程 = { ...流程, 节点列表: 流程.节点列表.map((项) => (项.名称 === 名称 ? { ...项, ...变化 } : 项)) }
    }

    let 已完成节点数 = 0
    let 执行回调: 流水线执行回调 = {
      节点开始: (名称) => {
        当前步骤 = { 名称, 开始: Date.now() }
        更新步骤(名称, { 状态: '运行中' })
        推送快照('运行中')
      },
      节点完成: (记录) => {
        更新步骤(记录.名称, { 状态: '完成', 耗时毫秒: 当前步骤 === null ? null : Date.now() - 当前步骤.开始 })
        当前步骤 = null
        已完成节点数++
        推送快照('运行中', { 最新节点: { ...记录, 序号: 已完成节点数 } })
      },
    }

    let 标记失败 = (): void => {
      if (当前步骤 !== null) 更新步骤(当前步骤.名称, { 状态: '失败', 耗时毫秒: Date.now() - 当前步骤.开始 })
    }

    let 对话更新回调 = (对话: 模型对话记录): void => {
      全部对话.set(对话.序号, 对话)
      推送快照('运行中', { 最新对话: 对话 })
    }

    let 创建模型 = (温度: number, 共享会话?: 模型对话会话): JSON模型调用器 =>
      new JSON模型调用器(this.来源, {
        温度,
        最多轮次: this.选项.每步最多尝试,
        客户端: 共享客户端,
        对话更新回调,
        分配序号,
        共享会话,
      })
    // 规划、各节点与冲突裁决在同一个对话中依次进行，后面的步骤能看到前面的全部内容。
    let 共享会话 = 创建模型(this.选项.执行温度).创建会话(
      '流水线共享对话',
      '你是受控写作流水线的协同专家。我们将按拓扑顺序依次完成流水线规划、世界构建、叙事大纲、话步与各表达层标注及最终成文；请严格遵守每一步的角色要求与 JSON 协议，并保持上下文连贯。',
    )

    let 规划模型 = 创建模型(this.选项.规划温度, 共享会话)
    let 节点模型 = 创建模型(this.选项.执行温度, 共享会话)
    let 裁决模型 = 创建模型(this.选项.裁决温度, 共享会话)

    try {
      let 规划器 = new 流水线规划器(this.注册表, 规划模型, 节点模型)
      let 裁决器 = this.创建冲突裁决器(裁决模型, 输出日志)
      let 输入: 流水线初始输入 = { 文本: 任务, 稿件: 上次?.正文, ir: 上次?.最终IR ?? undefined }
      输出日志('[流水线] 开始规划')
      let 流水线实例 = await 规划器.规划流水线(输入)
      输出日志(`[流水线] 规划完成：${流水线实例.获得拓扑序().join('、')}`)
      流程 = this.建立流程(流水线实例)
      推送快照('运行中')
      let 结果 = await this.执行并取唯一文本(流水线实例, 输入, 裁决器, 执行回调)
      最终IR = 结果.最终IR

      let 总耗时毫秒 = Date.now() - 开始
      输出日志(`[流水线] 运行完成，总耗时 ${(总耗时毫秒 / 1000).toFixed(1)}s`)
      推送快照('成功')
      return { 正文: 结果.正文, 最终IR, 调用记录: 排序对话列表(), 总耗时毫秒 }
    } catch (错误) {
      错误信息 = 错误 instanceof Error ? 错误.message : String(错误)
      标记失败()
      推送快照('失败')
      throw 错误
    }
  }

  private 建立流程(流水线实例: 流水线): 写作流程 {
    return {
      节点列表: 流水线实例.获得拓扑序().map((名称) => {
        let 节点 = 流水线实例.获得节点(名称)
        let 说明书 = 节点.获得说明书()
        return { 名称, 类型: 说明书.标识, 用途: 说明书.解决的问题, 参数: 节点.获得参数(), 状态: '等待', 耗时毫秒: null }
      }),
      边列表: 流水线实例.获得边列表(),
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
    输入: 流水线初始输入,
    裁决器: 冲突裁决器,
    执行回调: 流水线执行回调,
  ): Promise<{ 正文: string; 最终IR: 写作IR | null }> {
    let 结果 = await 流水线实例.执行(输入, 裁决器, 执行回调)
    let 出口们 = 流水线实例.获得出口节点名列表()
    let 唯一出口 = 出口们[0]
    let 产出 = 唯一出口 === undefined ? undefined : 结果.出口产出表.get(唯一出口)
    if (唯一出口 === undefined || 产出?.形态 !== '自然语言') {
      throw new Error('流水线出口节点未产出自然语言文本')
    }
    // 出口直接在文字上改动时，中间表示已与正文不符，不能留给下一次使用。
    let 与正文对应 = 流水线实例.获得节点(唯一出口).获得说明书().输入.形态 === '中间表示'
    return { 正文: 产出.文本, 最终IR: 与正文对应 ? 结果.最终IR : null }
  }
}

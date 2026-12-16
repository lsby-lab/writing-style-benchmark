import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { 正文候选, 正文结构Schema } from '../ir/body-candidate.js'
import { 叠加IR, type 基础IR, type 完整IR } from '../ir/ir.js'
import { 规划错误 } from '../ir/plan-errors.js'
import { 默认风格参数, type 风格参数配置 } from '../runtime/config.js'
import { 评价与级差理论 } from '../theories/appraisal-theory.js'
import { 内容构建理论 } from '../theories/content-theory.js'
import { 话语组织理论 } from '../theories/discourse-theory.js'
import { 信息裁剪理论 } from '../theories/information-trimming-theory.js'
import { 词汇映射理论 } from '../theories/lexical-mapping-theory.js'
import { 礼貌策略理论 } from '../theories/politeness-theory.js'
import { 韵律封装理论 } from '../theories/prosody-theory.js'
import { 言语行为理论 } from '../theories/speech-act-theory.js'
import type { 模型调用器 } from '../theories/theory-types.js'
import { 构造全篇正文提示 } from './pipeline-base.js'
import { 编译IR渲染清单 } from './render-manifest.js'

export type 步骤说明书 = Readonly<{ 步骤: string; 系统提示: string; 用户提示: string; jsonSchema: unknown }>

export type 会话推进结果 =
  | Readonly<{ 状态: '等待输入'; 会话id: string; 说明书: 步骤说明书 }>
  | Readonly<{ 状态: '校验失败'; 会话id: string; 错误信息: string; 说明书: 步骤说明书 }>
  | Readonly<{ 状态: '已完成'; 会话id: string; 正文: string }>

type 待决策节点 = { 说明书: 步骤说明书; 验证并解析: (载荷: unknown) => unknown; 解决: (解析值: unknown) => void }

/**
 * IR写作会话代表一次由外部智能体反向驱动的受控写作过程。
 * 它内部封装了会话标识、目标风格、理论推进状态机以及对外部提交载荷的领域校验闭环，
 * 不依赖任何后端大模型客户端。
 * 对外支持启动会话获取首步说明书、按步提交结构化决策并最终交付经过完整校验的正文。
 */
export class IR写作会话 {
  /** 创建并启动一个新的受控写作会话，推进到首个需要外部智能体决策的步骤。 */
  public static async 启动(输入: {
    写作任务: string
    风格?: { [K in keyof 风格参数配置]?: 风格参数配置[K] | undefined } | undefined
  }): Promise<{ 会话: IR写作会话; 结果: 会话推进结果 }> {
    let 会话 = new IR写作会话(输入)
    会话.启动后台理论流程()
    let 结果 = await 会话.等待下一状态()
    return { 会话, 结果 }
  }
  public readonly 会话id: string
  private readonly 写作任务: string
  private readonly 风格: 风格参数配置
  private readonly 题目类型: 'article' | 'rewrite' | 'dialogue'
  private 当前挂起: 待决策节点 | null = null
  private 最终正文: string | null = null
  private 致命错误: Error | null = null
  private 唤醒等待外部: (() => void) | null = null

  private constructor(输入: {
    写作任务: string
    风格?: { [K in keyof 风格参数配置]?: 风格参数配置[K] | undefined } | undefined
  }) {
    if (输入.写作任务.trim() === '') throw new Error('写作任务不能为空')
    this.会话id = randomUUID()
    this.写作任务 = 输入.写作任务.trim()
    let 合并风格: 风格参数配置 = { ...默认风格参数 }
    if (输入.风格 !== undefined) {
      if (输入.风格.角色名称 !== undefined) 合并风格.角色名称 = 输入.风格.角色名称
      if (输入.风格.句长倾向 !== undefined) 合并风格.句长倾向 = 输入.风格.句长倾向
      if (输入.风格.停顿节奏倾向 !== undefined) 合并风格.停顿节奏倾向 = 输入.风格.停顿节奏倾向
      if (输入.风格.虚词密度倾向 !== undefined) 合并风格.虚词密度倾向 = 输入.风格.虚词密度倾向
      if (输入.风格.典型句长区间 !== undefined) 合并风格.典型句长区间 = [...输入.风格.典型句长区间]
      if (输入.风格.偏好结尾标点 !== undefined) 合并风格.偏好结尾标点 = 输入.风格.偏好结尾标点
      if (输入.风格.心理与姿态描述 !== undefined) 合并风格.心理与姿态描述 = 输入.风格.心理与姿态描述
      if (输入.风格.权力差 !== undefined) 合并风格.权力差 = 输入.风格.权力差
      if (输入.风格.社交距离 !== undefined) 合并风格.社交距离 = 输入.风格.社交距离
      if (输入.风格.听话人称呼 !== undefined) 合并风格.听话人称呼 = 输入.风格.听话人称呼
    }
    this.风格 = 合并风格
    this.题目类型 = this.写作任务.includes('对话') ? 'dialogue' : 'article'
  }

  /** 向当前挂起的理论步骤提交 JSON 载荷；校验失败时保留当前步骤并返回具体错误信息。 */
  public async 提交当前步骤(载荷: unknown): Promise<会话推进结果> {
    if (this.致命错误 !== null) throw this.致命错误
    if (this.最终正文 !== null) throw new Error(`会话 ${this.会话id} 已完成，不可重复提交`)
    let 挂起 = this.当前挂起
    if (挂起 === null) throw new Error(`会话 ${this.会话id} 当前没有等待输入的步骤`)

    try {
      let 解析值 = 挂起.验证并解析(载荷)
      this.当前挂起 = null
      挂起.解决(解析值)
      return await this.等待下一状态()
    } catch (错误) {
      let 错误信息 =
        错误 instanceof 规划错误
          ? JSON.stringify(错误.问题列表, null, 2)
          : 错误 instanceof Error
            ? 错误.message
            : String(错误)
      return { 状态: '校验失败', 会话id: this.会话id, 错误信息, 说明书: 挂起.说明书 }
    }
  }

  private 启动后台理论流程(): void {
    let 反向模型: 模型调用器 = {
      调用JSON: <T>(阶段: string, 系统提示: string, 用户提示: string, schema: z.ZodType<T>): Promise<T> =>
        new Promise<T>((resolve) => {
          this.当前挂起 = {
            说明书: { 步骤: 阶段, 系统提示, 用户提示, jsonSchema: z.toJSONSchema(schema, { io: 'input' }) },
            验证并解析: (载荷: unknown): T => schema.parse(载荷),
            解决: (解析值: unknown): void => resolve(解析值 as T),
          }
          this.通知外部()
        }),
    }

    void this.运行理论主干(反向模型).catch((错误: unknown) => {
      this.致命错误 = 错误 instanceof Error ? 错误 : new Error(String(错误))
      this.通知外部()
    })
  }

  private async 运行理论主干(模型: 模型调用器): Promise<void> {
    let ir0: 基础IR = {
      原始任务: this.写作任务,
      提示任务: this.写作任务,
      题目类型: this.题目类型,
      语境: {
        语场话题: '未定',
        语式媒介: this.写作任务.includes('对话') ? '即时对话' : '正式长文',
        说话人: { key: 'speaker', 概念原型: this.风格.角色名称 ?? '说话人', 实体类别: '人称' },
        听话人: { key: 'reader', 概念原型: this.风格.听话人称呼 ?? '读者', 实体类别: '人称' },
        权力差: this.风格.权力差,
        社交距离: this.风格.社交距离,
      },
    }

    let ir1 = 叠加IR(ir0, await new 内容构建理论({ 模型 }).应用(ir0))
    let ir2 = 叠加IR(ir1, { 语境: { ...ir1.语境, 语场话题: ir1.内容.获得核心话题() } })
    let ir3 = 叠加IR(ir2, await new 话语组织理论({ 风格: this.风格, 模型 }).应用(ir2))
    let ir4 = 叠加IR(ir3, await new 礼貌策略理论({ 风格: this.风格, 模型 }).应用(ir3))
    let ir5 = 叠加IR(ir4, await new 言语行为理论({ 风格: this.风格, 模型 }).应用(ir4))
    let ir6 = 叠加IR(ir5, await new 评价与级差理论({ 风格: this.风格, 模型 }).应用(ir5))
    let ir7 = 叠加IR(ir6, await new 信息裁剪理论({ 风格: this.风格, 模型 }).应用(ir6))
    let ir8 = 叠加IR(ir7, await new 词汇映射理论({ 风格: this.风格, 模型 }).应用(ir7))
    let 最终IR: 完整IR = 叠加IR(
      ir8,
      new 韵律封装理论({ 典型句长区间: this.风格.典型句长区间, 偏好结尾标点: this.风格.偏好结尾标点 }).应用(ir8),
    )

    let 渲染清单 = 编译IR渲染清单(最终IR)
    let 候选 = await 模型.调用JSON(
      '整篇正文直出',
      '你是受限表层写作者，依据固定内容与话语计划完成自然的中文作品。',
      构造全篇正文提示(渲染清单, this.写作任务, this.风格),
      正文结构Schema.transform((结构) => new 正文候选({ 结构, 话语: 最终IR.话语, 题目类型: this.题目类型 })),
    )
    this.最终正文 = 候选.获得正文()
    this.通知外部()
  }

  private 通知外部(): void {
    let 回调 = this.唤醒等待外部
    this.唤醒等待外部 = null
    回调?.()
  }

  private async 等待下一状态(): Promise<会话推进结果> {
    if (this.致命错误 === null && this.最终正文 === null && this.当前挂起 === null) {
      await new Promise<void>((resolve) => {
        this.唤醒等待外部 = resolve
      })
    }
    if (this.致命错误 !== null) throw this.致命错误
    if (this.最终正文 !== null) {
      return { 状态: '已完成', 会话id: this.会话id, 正文: this.最终正文 }
    }
    if (this.当前挂起 !== null) {
      return { 状态: '等待输入', 会话id: this.会话id, 说明书: this.当前挂起.说明书 }
    }
    throw new Error('会话状态异常：未产出任何结果')
  }
}

import type { z } from 'zod'
import type { 命题提及 } from '../../ir/discourse-plan.js'
import { 槽位所属层, type 写作IR, type 写作IR增量, type 写作IR槽位, type 写作层 } from '../../ir/ir.js'
import type { 讲述计划 } from '../../ir/narration-plan.js'
import type { 发声者类别 } from '../../ir/speaker.js'

export type 模型调用选项 = Readonly<{ 温度?: number; 最多轮次?: number }>

/** 受控 JSON 模型调用器：由流水线运行时注入，理论本身不直接耦合底层 SDK。 */
export type 模型调用器 = Readonly<{
  调用JSON: <T>(
    阶段: string,
    系统提示: string,
    用户提示: string,
    schema: z.ZodType<T>,
    选项?: 模型调用选项,
  ) => Promise<T>
}>

/**
 * 语言学理论代表受控写作体系中一类独立的语用、语义或话语建模机制。
 * 每个具体理论类声明静态 `参数Schema` 与 `说明书`，按自身需要读取中间表示，并只写入自己负责的那一格。
 */
export abstract class 语言学理论<前置需求 extends Record<string, unknown>, 新增产出 extends Record<string, unknown>> {
  public abstract readonly 名称: string
  public abstract 应用(ir: 前置需求): Promise<新增产出> | 新增产出
}

export type 理论标识 =
  | '内容'
  | '叙事结构'
  | '话轮'
  | '言语呈现'
  | '语域'
  | '礼貌'
  | '言语行为'
  | '评价'
  | '信息裁剪'
  | '修辞扩展'
  | '信息结构'
  | '词汇映射'
  | '韵律'

/** 整篇：全文一份参数；发声者：每个发声者一份，只处理该发声者的话语；发声者对：每对说话方与听话方一份。 */
export type 作用范围 = '整篇' | '发声者' | '发声者对'

export type 作用对象 =
  | Readonly<{ 类型: '整篇' }>
  | Readonly<{ 类型: '发声者'; 发声者key: string }>
  | Readonly<{ 类型: '发声者对'; 说话方key: string; 听话方key: string | null }>

/**
 * 理论说明书是规划阶段了解一个理论的唯一来源。
 * 硬依赖缺失时理论无法运行；软依赖存在时读取参考，不存在时按没有这项信息处理。
 */
export type 理论说明书 = Readonly<{
  标识: 理论标识
  依据: string
  解决的问题: string
  适用情形: string
  不必使用的情形: string
  作用范围: 作用范围
  /** 作用范围为发声者时，限定可作用的发声者类别；不填表示不限。 */
  可作用类别?: readonly 发声者类别[] | undefined
  读取: string
  写入: 写作IR槽位
  硬依赖: readonly 理论标识[]
  软依赖: readonly 理论标识[]
}>

/** 理论所属的层，由它写入的槽位决定。 */
export function 获得理论层(说明书: 理论说明书): 写作层 {
  return 槽位所属层[说明书.写入]
}

export type 理论执行上下文<参数> = Readonly<{
  ir: 写作IR
  参数: 参数
  作用对象: 作用对象
  模型: 模型调用器
  /** 下游节点因本节点产物无法继续时给出的原因，供重做时参考。 */
  反馈?: string | undefined
  /** 修复阶段只处理这些节拍中的提及；不填表示处理作用对象的全部提及。 */
  限定节拍?: ReadonlySet<string> | undefined
}>

/** 流水线执行器所见的理论：说明书、参数协议，以及从中间表示到本理论产物的执行入口。 */
export type 理论定义<参数 = unknown> = Readonly<{
  说明书: 理论说明书
  参数Schema: z.ZodType<参数>
  执行: (上下文: 理论执行上下文<参数>) => Promise<写作IR增量>
}>

/** 取出硬依赖产物；缺失说明流水线图不满足依赖，属于程序错误。 */
export function 要求产物<T>(值: T | undefined, 理论: 理论标识, 槽位: string): T {
  if (值 === undefined) throw new Error(`${理论}理论缺少硬依赖产物：${槽位}`)
  return 值
}

/** 取出作用对象中的发声者 key，作用对象类型不符时报错。 */
export function 要求发声者对象(作用对象: 作用对象, 理论: 理论标识): string {
  if (作用对象.类型 !== '发声者') throw new Error(`${理论}理论的作用对象必须是发声者`)
  return 作用对象.发声者key
}

/** 按修复节点限定的节拍筛选目标提及；未限定时原样返回。 */
export function 筛选限定节拍(
  提及列表: readonly 命题提及[],
  讲述: 讲述计划,
  限定节拍: ReadonlySet<string> | undefined,
): readonly 命题提及[] {
  if (限定节拍 === undefined) return 提及列表
  return 提及列表.filter((提及) => 限定节拍.has(讲述.获得提及所属节拍(提及).key))
}

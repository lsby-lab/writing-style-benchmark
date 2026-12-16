import type { z } from 'zod'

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
 * 具体理论内部封装自身所需的配置与执行能力，并对满足前置需求的中间表示产出新增切片。
 * 通过统一契约向流水线提供多态化的理论推进能力。
 */
export abstract class 语言学理论<前置需求 extends Record<string, unknown>, 新增产出 extends Record<string, unknown>> {
  public abstract readonly 名称: string
  public abstract 应用(ir: 前置需求): Promise<新增产出> | 新增产出
}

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
 * 规范约定：
 * 1. 每个具体理论类必须声明静态 `参数Schema`，并按消费者内聚原则自主管理该理论及其任务适配所需的全部参数；
 * 2. 仅由最终成文排版或表层渲染统一消费的配置（如标题、分段、句首话语标记）留在外层排版配置中，避免流水线中转单一模块参数；
 * 3. 对满足前置需求的中间表示产出新增注解切片，通过统一契约向流水线提供多态化的理论推进能力。
 */
export abstract class 语言学理论<前置需求 extends Record<string, unknown>, 新增产出 extends Record<string, unknown>> {
  public abstract readonly 名称: string
  public abstract 应用(ir: 前置需求): Promise<新增产出> | 新增产出
}

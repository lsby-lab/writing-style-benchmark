import { z } from 'zod'
import { 调用模型, type API配置, type 模型消息, type 调用结果 } from '../execution/model.js'
import { 计算指纹 } from './provenance.js'

let 评分项 = z.object({ score: z.number().int().min(1).max(5), reason: z.string().min(1) }).strict()

export let 单题评分格式 = z
  .object({
    style: 评分项,
    quality: 评分项,
    naturalness: 评分项,
    observations: z.array(
      z
        .object({ type: z.enum(['copying', 'reference_leakage', 'format', 'other']), detail: z.string().min(1) })
        .strict(),
    ),
  })
  .strict()

export type 单题评分 = z.infer<typeof 单题评分格式>

export type 评分结果输出 = {
  评分: 单题评分
  评分API: API配置
  评分调用: 调用结果
  评分消息指纹: string
  评分格式指纹: string
}

export class 评分解析错误 extends Error {
  public constructor(
    原因: unknown,
    public readonly 评分调用: 调用结果,
    public readonly 评分消息指纹: string,
    public readonly 评分格式指纹: string,
  ) {
    super(原因 instanceof Error ? 原因.message : String(原因))
  }
}

export function 导出JSON格式(格式: typeof 单题评分格式): Record<string, unknown> {
  let 输出 = z.toJSONSchema(格式)
  delete 输出.$schema
  return 输出
}

/** 评分器抽象基类：统一封装标准 LLM 结构化评分调用与解析校验流程。 */
export abstract class 评分器<T输入> {
  public abstract readonly 名称: string
  public readonly api配置?: API配置

  public abstract 评分(输入: T输入): Promise<评分结果输出>

  protected async 执行LLM评分(api配置: API配置, 评分消息: 模型消息[]): Promise<评分结果输出> {
    let 评分格式 = 导出JSON格式(单题评分格式)
    let 评分消息指纹 = 计算指纹(评分消息)
    let 评分格式指纹 = 计算指纹(评分格式)
    let 评分调用 = await 调用模型(api配置, 评分消息, 评分格式)
    try {
      let 评分 = 单题评分格式.parse(JSON.parse(评分调用.text))
      return { 评分, 评分API: api配置, 评分调用, 评分消息指纹, 评分格式指纹 }
    } catch (错误) {
      throw new 评分解析错误(错误, 评分调用, 评分消息指纹, 评分格式指纹)
    }
  }
}

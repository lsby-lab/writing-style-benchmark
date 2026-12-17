import { z } from 'zod'
import { IR流水线基类, type IR写作输入, type 流水线运行状态 } from '../model/pipeline/pipeline-base.js'
import { 编译渲染例句提示 } from '../model/pipeline/style-exemplars.js'

let 跳过流水线输出Schema = z.object({ 正文: z.string().trim().min(1) }).strict()

/**
 * 跳过流水线：
 * 不执行任何语言学理论与 IR 规划，直接通过模型调用器按 JSON Schema 生成最终正文。
 */
export class 跳过流水线 extends IR流水线基类 {
  public readonly 名称 = 'ir-pipeline-skip'
  public readonly 说明 = '跳过 IR 规划与渲染清单，直接以风格参数提示词通过模型调用器生成正文。'

  protected async 执行策略(状态: 流水线运行状态, _输入: IR写作输入): Promise<string> {
    let 例句提示 = 编译渲染例句提示(状态.风格)
    let 用户提示 = [
      `目标人设与风格：${JSON.stringify(状态.风格)}`,
      ...(例句提示 !== '' ? [例句提示] : []),
      `写作任务：\n${状态.提示任务}`,
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(跳过流水线输出Schema))}`,
    ].join('\n\n')

    let 结果 = await this.调用JSON(
      状态,
      '跳过流水线直调',
      '你是一个中文写作者。请严格依照给定的风格参数与写作要求完成输出，只返回合法 JSON。',
      用户提示,
      跳过流水线输出Schema,
      { 温度: 0.65, 最多轮次: 1 },
    )
    return 结果.正文
  }
}

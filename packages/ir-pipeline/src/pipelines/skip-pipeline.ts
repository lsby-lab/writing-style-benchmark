import { IR流水线基类, type IR写作输入, type 流水线运行状态 } from '../model/pipeline/pipeline-base.js'
import { 编译渲染例句提示 } from '../model/pipeline/style-exemplars.js'

/**
 * 跳过流水线：
 * 不执行任何语言学理论与 IR 规划，直接将风格参数与原始任务交给模型生成纯文本正文，用于对照验证流水线效果。
 */
export class 跳过流水线 extends IR流水线基类 {
  public readonly 名称 = 'ir-pipeline-skip'
  public readonly 说明 = '跳过 IR 规划与渲染清单，直接以风格参数提示词调用模型生成纯文本。'

  protected async 执行策略(状态: 流水线运行状态, _输入: IR写作输入): Promise<string> {
    let 支持温度 = this.完整配置.模型?.支持温度 ?? true
    let 例句提示 = 编译渲染例句提示(状态.风格)
    let 用户提示 = [
      `目标人设与风格：${JSON.stringify(状态.风格)}`,
      ...(例句提示 !== '' ? [例句提示] : []),
      `写作任务：\n${状态.提示任务}`,
    ].join('\n\n')
    let 消息列表: Array<{ role: 'system' | 'user'; content: string }> = [
      { role: 'system', content: '你是一个中文写作者。请严格依照给定的风格参数与写作要求完成输出，只输出最终正文。' },
      { role: 'user', content: 用户提示 },
    ]
    let 温度 = 0.65
    let 请求参数: Record<string, unknown> = { ...(支持温度 ? { temperature: 温度 } : {}) }

    let 开始毫秒 = Date.now()
    let 响应 = await 状态.客户端.chat.completions.create({
      model: 状态.模型名称,
      ...(支持温度 ? { temperature: 温度 } : {}),
      messages: 消息列表,
    })
    let 耗时毫秒 = Date.now() - 开始毫秒
    let 文本 = 响应.choices[0]?.message.content?.trim() ?? ''
    let 结束原因 = 响应.choices[0]?.finish_reason ?? null
    let 用量 = 响应.usage ?? null

    状态.模型调用列表.push({
      阶段: '跳过流水线直调',
      轮次: 1,
      模型: 状态.模型名称,
      请求参数,
      输入消息: 消息列表.map((m) => ({ ...m })),
      原始输出: 文本,
      耗时毫秒,
      结束原因,
      用量,
    })

    if (文本 === '') {
      throw new Error('跳过流水线直调：模型返回空正文')
    }
    return 文本
  }
}

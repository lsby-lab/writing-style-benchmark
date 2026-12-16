import { z } from 'zod'
import { 正文候选 } from '../model/ir/body-candidate.js'
import { IR流水线基类, type IR写作输入, type 流水线运行状态 } from '../model/pipeline/pipeline-base.js'
import { 编译IR渲染清单, 编译单片段渲染清单 } from '../model/pipeline/render-manifest.js'
import { 编译渲染例句提示 } from '../model/pipeline/style-exemplars.js'

let 首段结构Schema = z.object({
  标题: z
    .string()
    .regex(/^[^\r\n]+$/u, '标题须单行')
    .trim()
    .min(1),
  正文: z.string().trim().min(1),
})
let 续段结构Schema = z.object({ 正文: z.string().trim().min(1) })

/**
 * 逐段生成流水线：
 * 依次推进各平权语言学理论得到完整 IR，再按片段顺序逐段生成正文，
 * 每次仅向模型注入全局事实、前文已写段落与当前片段的局部约束。
 */
export class 逐段生成流水线 extends IR流水线基类 {
  public readonly 名称 = 'ir-pipeline-segment-by-segment'
  public readonly 说明 = '统一IR + 平权理论组合 + 按片段顺序逐段生成正文。'

  protected async 执行策略(状态: 流水线运行状态, 输入: IR写作输入): Promise<string> {
    let 最终IR = await this.构建完整IR(状态, 输入)

    this.记录IR快照(状态, 最终IR)
    状态.渲染清单 = 编译IR渲染清单(最终IR)

    let 片段列表 = 最终IR.话语.获得片段列表()
    let 标题 = ''
    let 已写片段: Array<{ 片段key: string; 正文: string }> = []

    for (let [索引, 片段] of 片段列表.entries()) {
      let 单段清单 = 编译单片段渲染清单(最终IR, 片段)
      let 例句提示 = 编译渲染例句提示(状态.风格)
      let 上下文说明 =
        已写片段.length === 0
          ? '这是全文第一段，请同时拟定单行标题并写出本段正文。'
          : `前文已生成内容：\n${已写片段.map((项) => `【${项.片段key}】${项.正文}`).join('\n')}\n请自然承接前文，只写出当前片段 ${片段.key} 的正文，不要重复前文或提前剧透后续片段。`
      let 用户提示 = [
        `目标人设与风格：${JSON.stringify(状态.风格)}`,
        `原始任务：${状态.提示任务}`,
        上下文说明,
        单段清单,
        ...(例句提示 !== '' ? [例句提示] : []),
      ].join('\n')

      if (索引 === 0) {
        let 结果 = await this.调用JSON(
          状态,
          `逐段正文生成 ${片段.key}`,
          '你是受限表层写作者，按当前片段约束自然写出标题与本段正文。',
          `${用户提示}\n严格 JSON 协议：${JSON.stringify(z.toJSONSchema(首段结构Schema))}`,
          首段结构Schema,
          { 温度: 0.65, 最多轮次: 2 },
        )
        标题 = 结果.标题.trim()
        已写片段.push({ 片段key: 片段.key, 正文: 结果.正文.trim() })
      } else {
        let 结果 = await this.调用JSON(
          状态,
          `逐段正文生成 ${片段.key}`,
          '你是受限表层写作者，承接前文并按当前片段约束自然写出本段正文。',
          `${用户提示}\n严格 JSON 协议：${JSON.stringify(z.toJSONSchema(续段结构Schema))}`,
          续段结构Schema,
          { 温度: 0.65, 最多轮次: 2 },
        )
        已写片段.push({ 片段key: 片段.key, 正文: 结果.正文.trim() })
      }
    }

    return new 正文候选({ 结构: { 标题, 片段列表: 已写片段 }, 话语: 最终IR.话语, 题目类型: 状态.题目类型 }).获得正文()
  }
}

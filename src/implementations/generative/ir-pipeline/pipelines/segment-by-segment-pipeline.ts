import { z } from 'zod'
import type { 生成输入 } from '../../../../base/generative.js'
import { 正文候选 } from '../model/domain/body-candidate.js'
import { IR流水线基类, type 流水线运行状态 } from '../model/pipelines/pipeline-base.js'
import { 编译IR渲染清单, 编译单片段渲染清单 } from '../model/realization/render-manifest.js'

let 首段结构Schema = z.object({ 标题: z.string().min(1), 正文: z.string().min(1) })
let 续段结构Schema = z.object({ 正文: z.string().min(1) })

/**
 * 逐段生成流水线：
 * 完成事件内容规划、话语片段规划与语用理论注解后，按片段顺序逐段生成正文，
 * 每次仅向模型注入全局事实、前文已写段落与当前片段的局部注解约束，降低长程均质化与强行升华倾向。
 */
export class 逐段生成流水线 extends IR流水线基类 {
  public readonly 名称 = 'ir-pipeline'
  public readonly 说明 = '内容与话语规划 + 语用理论注解 + 按片段顺序逐段生成正文。'

  protected async 执行策略(状态: 流水线运行状态, 输入: 生成输入): Promise<string> {
    let { 话语, 已注解IR } = await this.构建已注解IR(状态, 输入)
    状态.渲染清单 = 编译IR渲染清单(已注解IR)

    let 片段列表 = 话语.获得片段列表()
    let 标题 = ''
    let 已写片段: Array<{ 片段key: string; 正文: string }> = []

    for (let [索引, 片段] of 片段列表.entries()) {
      let 单段清单 = 编译单片段渲染清单(已注解IR, 片段)
      let 上下文说明 =
        已写片段.length === 0
          ? '这是全文第一段，请同时拟定单行标题并写出本段正文。'
          : `前文已生成内容：\n${已写片段.map((项) => `【${项.片段key}】${项.正文}`).join('\n')}\n请自然承接前文，只写出当前片段 ${片段.key} 的正文，不要重复前文或提前剧透后续片段。`
      let 用户提示 = [
        `目标人设与风格：${JSON.stringify(状态.风格)}`,
        `原始任务：${状态.提示任务}`,
        上下文说明,
        单段清单,
      ].join('\n')

      if (索引 === 0) {
        let 结果 = await this.调用JSON(
          状态.客户端,
          状态.模型名称,
          `逐段正文生成 ${片段.key}`,
          状态.模型调用列表,
          '你是受限表层写作者，按当前片段约束自然写出标题与本段正文。',
          `${用户提示}\n严格 JSON 协议：${JSON.stringify(z.toJSONSchema(首段结构Schema))}`,
          首段结构Schema,
          { 温度: 0.65, 最多轮次: 2 },
        )
        标题 = 结果.标题.trim()
        已写片段.push({ 片段key: 片段.key, 正文: 结果.正文.trim() })
      } else {
        let 结果 = await this.调用JSON(
          状态.客户端,
          状态.模型名称,
          `逐段正文生成 ${片段.key}`,
          状态.模型调用列表,
          '你是受限表层写作者，承接前文并按当前片段约束自然写出本段正文。',
          `${用户提示}\n严格 JSON 协议：${JSON.stringify(z.toJSONSchema(续段结构Schema))}`,
          续段结构Schema,
          { 温度: 0.65, 最多轮次: 2 },
        )
        已写片段.push({ 片段key: 片段.key, 正文: 结果.正文.trim() })
      }
    }

    return new 正文候选({ 序号: 1, 结构: { 标题, 片段列表: 已写片段 }, 话语, 题目类型: 状态.题目类型 }).获得正文()
  }
}

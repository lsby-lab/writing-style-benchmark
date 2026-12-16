import { z } from 'zod'
import type { 生成输入 } from '../../../../base/generative.js'
import { 正文候选 } from '../model/ir/body-candidate.js'
import { 叠加IR, type 完整IR } from '../model/ir/ir.js'
import { IR流水线基类, type 流水线运行状态 } from '../model/pipeline/pipeline-base.js'
import { 编译IR渲染清单, 编译单片段渲染清单 } from '../model/pipeline/render-manifest.js'
import { 提取人设参数 } from '../model/runtime/config.js'
import { 评价与级差理论 } from '../model/theories/appraisal-theory.js'
import { 内容构建理论 } from '../model/theories/content-theory.js'
import { 话语组织理论 } from '../model/theories/discourse-theory.js'
import { 信息裁剪理论 } from '../model/theories/information-trimming-theory.js'
import { 词汇映射理论 } from '../model/theories/lexical-mapping-theory.js'
import { 礼貌策略理论 } from '../model/theories/politeness-theory.js'
import { 韵律封装理论 } from '../model/theories/prosody-theory.js'
import { 言语行为理论 } from '../model/theories/speech-act-theory.js'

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
 * 依次推进七个平权语言学理论得到完整 IR，再按片段顺序逐段生成正文，
 * 每次仅向模型注入全局事实、前文已写段落与当前片段的局部约束。
 */
export class 逐段生成流水线 extends IR流水线基类 {
  public readonly 名称 = 'ir-pipeline'
  public readonly 说明 = '统一IR + 平权理论组合 + 按片段顺序逐段生成正文。'

  protected async 执行策略(状态: 流水线运行状态, 输入: 生成输入): Promise<string> {
    let 人设 = 提取人设参数(状态.风格)
    let ir0 = this.创建基础IR(状态, 输入)
    let ir1 = await this.应用理论(状态, ir0, new 内容构建理论({ 模型: 状态.模型调用器, 参数: 状态.风格.内容 }))
    let ir2 = 叠加IR(ir1, { 语境: { ...ir1.语境, 语场话题: ir1.内容.获得核心话题() } })
    let ir3 = await this.应用理论(状态, ir2, new 话语组织理论({ 人设, 模型: 状态.模型调用器, 参数: 状态.风格.话语 }))
    let ir4 = await this.应用理论(状态, ir3, new 礼貌策略理论({ 人设, 模型: 状态.模型调用器, 参数: 状态.风格.礼貌 }))
    let ir5 = await this.应用理论(
      状态,
      ir4,
      new 言语行为理论({ 人设, 模型: 状态.模型调用器, 参数: 状态.风格.言语行为 }),
    )
    let ir6 = await this.应用理论(状态, ir5, new 评价与级差理论({ 人设, 模型: 状态.模型调用器, 参数: 状态.风格.评价 }))
    let ir7 = await this.应用理论(状态, ir6, new 信息裁剪理论({ 人设, 模型: 状态.模型调用器, 参数: 状态.风格.裁剪 }))
    let ir8 = await this.应用理论(状态, ir7, new 词汇映射理论({ 人设, 模型: 状态.模型调用器, 参数: 状态.风格.词汇 }))
    let 最终IR: 完整IR = await this.应用理论(
      状态,
      ir8,
      new 韵律封装理论({ 典型句长区间: 状态.风格.韵律.典型句长区间, 偏好结尾标点: 状态.风格.韵律.偏好结尾标点 }),
    )

    this.记录IR快照(状态, 最终IR)
    状态.渲染清单 = 编译IR渲染清单(最终IR)

    let 片段列表 = 最终IR.话语.获得片段列表()
    let 标题 = ''
    let 已写片段: Array<{ 片段key: string; 正文: string }> = []

    for (let [索引, 片段] of 片段列表.entries()) {
      let 单段清单 = 编译单片段渲染清单(最终IR, 片段)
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

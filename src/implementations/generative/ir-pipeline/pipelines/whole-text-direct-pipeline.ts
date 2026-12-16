import type { 生成输入 } from '../../../../base/generative.js'
import { 正文候选, 正文结构Schema } from '../model/ir/body-candidate.js'
import { 叠加IR, type 完整IR } from '../model/ir/ir.js'
import { IR流水线基类, type 流水线运行状态 } from '../model/pipeline/pipeline-base.js'
import { 编译IR渲染清单 } from '../model/pipeline/render-manifest.js'
import { 提取人设参数 } from '../model/runtime/config.js'
import { 评价与级差理论 } from '../model/theories/appraisal-theory.js'
import { 内容构建理论 } from '../model/theories/content-theory.js'
import { 话语组织理论 } from '../model/theories/discourse-theory.js'
import { 信息裁剪理论 } from '../model/theories/information-trimming-theory.js'
import { 词汇映射理论 } from '../model/theories/lexical-mapping-theory.js'
import { 礼貌策略理论 } from '../model/theories/politeness-theory.js'
import { 韵律封装理论 } from '../model/theories/prosody-theory.js'
import { 言语行为理论 } from '../model/theories/speech-act-theory.js'

/**
 * 整篇直出流水线：
 * 依次推进七个平权语言学理论得到完整 IR，编译全篇渲染清单后一次性生成整篇正文。
 */
export class 整篇直出流水线 extends IR流水线基类 {
  public readonly 名称 = 'ir-pipeline'
  public readonly 说明 = '统一IR + 平权理论组合 + 全篇清单一次直出。'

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
    let 渲染清单 = 编译IR渲染清单(最终IR)
    状态.渲染清单 = 渲染清单

    let 候选 = await this.调用JSON(
      状态,
      '整篇正文直出',
      '你是受限表层写作者，依据固定内容与话语计划完成自然的中文作品。',
      this.构造正文提示(渲染清单, 状态.提示任务, 状态.风格),
      正文结构Schema.transform((结构) => new 正文候选({ 结构, 话语: 最终IR.话语, 题目类型: 状态.题目类型 })),
      { 温度: 0.65, 最多轮次: 1 },
    )
    return 候选.获得正文()
  }
}

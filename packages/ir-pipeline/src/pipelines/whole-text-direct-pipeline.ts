import { 正文候选, 正文结构Schema } from '../model/ir/body-candidate.js'
import { IR流水线基类, type IR写作输入, type 流水线运行状态 } from '../model/pipeline/pipeline-base.js'
import { 编译IR渲染清单 } from '../model/pipeline/render-manifest.js'
import { 编译渲染例句提示 } from '../model/pipeline/style-exemplars.js'

/**
 * 整篇直出流水线：
 * 依次推进各平权语言学理论得到完整 IR，编译全篇渲染清单后一次性生成整篇正文。
 */
export class 整篇直出流水线 extends IR流水线基类 {
  public readonly 名称 = 'ir-pipeline-whole-text'
  public readonly 说明 = '统一IR + 平权理论组合 + 全篇清单一次直出。'

  protected async 执行策略(状态: 流水线运行状态, 输入: IR写作输入): Promise<string> {
    let 最终IR = await this.构建完整IR(状态, 输入)

    this.记录IR快照(状态, 最终IR)
    let 渲染清单 = 编译IR渲染清单(最终IR)
    状态.渲染清单 = 渲染清单

    let 例句提示 = 编译渲染例句提示(状态.风格)

    let 候选 = await this.调用JSON(
      状态,
      '整篇正文直出',
      '你是受限表层写作者，依据固定内容与话语计划完成自然的中文作品。',
      this.构造正文提示(渲染清单, 状态.提示任务, 状态.风格, 例句提示),
      正文结构Schema.transform((结构) => new 正文候选({ 结构, 话语: 最终IR.话语, 题目类型: 状态.题目类型 })),
      { 温度: 0.65, 最多轮次: 1 },
    )
    return 候选.获得正文()
  }
}

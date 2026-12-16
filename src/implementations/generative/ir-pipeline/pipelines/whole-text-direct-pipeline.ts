import type { 生成输入 } from '../../../../base/generative.js'
import { 正文候选 } from '../model/domain/body-candidate.js'
import { IR流水线基类, type 流水线运行状态 } from '../model/pipelines/pipeline-base.js'
import { 正文结构Schema } from '../model/planning/realization-schema.js'
import { 编译IR渲染清单 } from '../model/realization/render-manifest.js'

/**
 * 整篇直出流水线：
 * 完成事件内容规划、话语片段规划与语用理论注解后，编译全篇渲染清单，
 * 一次性生成整篇结构化正文并直接交付。
 */
export class 整篇直出流水线 extends IR流水线基类 {
  public readonly 名称 = 'ir-pipeline'
  public readonly 说明 = '内容与话语规划 + 语用理论注解 + 全篇清单一次直出。'

  protected async 执行策略(状态: 流水线运行状态, 输入: 生成输入): Promise<string> {
    let { 话语, 已注解IR } = await this.构建已注解IR(状态, 输入)
    let 渲染清单 = 编译IR渲染清单(已注解IR)
    状态.渲染清单 = 渲染清单

    let 候选 = await this.调用JSON(
      状态.客户端,
      状态.模型名称,
      '整篇正文直出',
      状态.模型调用列表,
      '你是受限表层写作者，依据固定内容与话语计划完成自然的中文作品。',
      this.构造正文提示(渲染清单, 状态.提示任务, 状态.风格),
      正文结构Schema.transform((结构) => new 正文候选({ 序号: 1, 结构, 话语, 题目类型: 状态.题目类型 })),
      { 温度: 0.65, 最多轮次: 1 },
    )
    return 候选.获得正文()
  }
}

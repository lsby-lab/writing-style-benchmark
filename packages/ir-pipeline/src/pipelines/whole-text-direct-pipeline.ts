import { 正文候选, 正文结构Schema } from '../model/ir/body-candidate.js'
import { IR流水线基类, type IR写作输入, type 流水线运行状态 } from '../model/pipeline/pipeline-base.js'
import { 编译IR渲染清单 } from '../model/pipeline/render-manifest.js'
import { 编译渲染例句提示 } from '../model/pipeline/style-exemplars.js'
import { 评价与级差理论 } from '../model/theories/appraisal-theory.js'
import { 内容构建理论 } from '../model/theories/content-theory.js'
import { 话语组织理论 } from '../model/theories/discourse-theory.js'
import { 信息结构理论 } from '../model/theories/information-structure-theory.js'
import { 信息裁剪理论 } from '../model/theories/information-trimming-theory.js'
import { 词汇映射理论 } from '../model/theories/lexical-mapping-theory.js'
import { 礼貌策略理论 } from '../model/theories/politeness-theory.js'
import { 韵律封装理论 } from '../model/theories/prosody-theory.js'
import { 语域理论 } from '../model/theories/register-theory.js'
import { 修辞扩展理论 } from '../model/theories/rhetorical-expansion-theory.js'
import { 言语行为理论 } from '../model/theories/speech-act-theory.js'

/**
 * 整篇直出流水线：
 * 显式串联全部平权语言学理论得到完整 IR，编译全篇渲染清单后一次性生成整篇正文。
 */
export class 整篇直出流水线 extends IR流水线基类 {
  public readonly 名称 = 'ir-pipeline-whole-text'
  public readonly 说明 = '统一IR + 平权理论组合 + 全篇清单一次直出。'

  protected async 执行策略(状态: 流水线运行状态, 输入: IR写作输入): Promise<string> {
    let 人设 = 状态.风格.人设
    let 理论 = 状态.风格.理论
    let 模型 = 状态.模型调用器

    let ir0 = this.创建基础IR(状态, 输入)
    let ir1 = await this.应用理论(状态, ir0, new 内容构建理论({ 模型, 参数: 理论.内容 }))
    let ir2 = await this.应用理论(状态, ir1, new 语域理论({ 参数: 理论.语域 }))
    let ir3 = await this.应用理论(状态, ir2, new 话语组织理论({ 人设, 模型, 参数: 理论.话语 }))
    let ir4 = await this.应用理论(状态, ir3, new 礼貌策略理论({ 人设, 模型, 参数: 理论.礼貌 }))
    let ir5 = await this.应用理论(状态, ir4, new 言语行为理论({ 人设, 模型, 参数: 理论.行为 }))
    let ir6 = await this.应用理论(状态, ir5, new 评价与级差理论({ 人设, 模型, 参数: 理论.评价 }))
    let ir7 = await this.应用理论(状态, ir6, new 信息裁剪理论({ 人设, 模型, 参数: 理论.裁剪 }))
    let ir8 = await this.应用理论(状态, ir7, new 修辞扩展理论({ 人设, 模型, 参数: 理论.扩展 }))
    let ir9 = await this.应用理论(状态, ir8, new 信息结构理论({ 人设, 模型, 参数: 理论.结构 }))
    let ir10 = await this.应用理论(状态, ir9, new 词汇映射理论({ 人设, 模型, 参数: 理论.词汇 }))
    let 最终IR = await this.应用理论(状态, ir10, new 韵律封装理论({ 人设, 模型, 参数: 理论.韵律 }))

    this.记录IR快照(状态, 最终IR)
    let 渲染清单 = 编译IR渲染清单(最终IR, 状态.风格)
    状态.渲染清单 = 渲染清单

    let 例句提示 = 编译渲染例句提示(状态.风格)

    let 候选 = await this.调用JSON(
      状态,
      '整篇正文直出',
      '你是受限表层写作者，依据固定内容与话语计划完成自然的中文作品。',
      this.构造正文提示(渲染清单, 状态.提示任务, 状态.风格, 例句提示),
      正文结构Schema.transform(
        (结构) =>
          new 正文候选({
            结构,
            话语: 最终IR.话语,
            题目类型: 状态.题目类型,
            输出标题: 状态.风格.排版与修辞.输出标题,
            段落分隔符: 状态.风格.排版与修辞.段落分隔符,
          }),
      ),
      this.获得渲染调用选项(),
    )
    return 候选.获得正文()
  }
}

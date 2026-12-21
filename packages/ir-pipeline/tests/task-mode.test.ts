import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 构造任务模式成文系统提示, type 题目类型 } from '../src/model/ir/ir-planner.js'
import { 规划流水线 } from '../src/model/planned/pipeline-plan.js'
import { 构造全篇正文提示, 编译IR渲染清单 } from '../src/model/render/render-manifest.js'
import { 理论参数集Schema } from '../src/model/runtime/config.js'
import { 内容构建理论 } from '../src/model/theories/content-theory.js'
import { 话语组织理论 } from '../src/model/theories/discourse-theory.js'
import { 构造完整IR示例, 测试风格参数示例 } from '../test-support/candidate-cases.js'

await test('流水线规划、内容构建、话语组织与成文提示在三种模式下分别注入对应约束', async (): Promise<void> => {
  let 记录提示: Array<{ 阶段: string; 系统: string; 用户: string }> = []
  let { ir } = 构造完整IR示例()

  let 假模型 = {
    调用JSON: async <T>(
      阶段: string,
      系统提示: string,
      用户提示: string,
      schema: { parse: (数据: unknown) => T },
    ): Promise<T> => {
      记录提示.push({ 阶段, 系统: 系统提示, 用户: 用户提示 })
      if (阶段 === '流水线规划') {
        return schema.parse({
          理由: '测试规划',
          听话人: '同事',
          讲述: { 开场: null, 对读者: '不提读者', 个人经历: null, 收尾: null },
          内容: { 事件颗粒度: '均衡叙事', 闲笔数量区间: null, 转写去修辞: false },
          话语: { 叙事推进偏好: '线性顺叙', 段落合并倾向: '短段明快' },
          韵律: {
            句长倾向: '短句为主',
            典型句长区间: [6, 15],
            停顿节奏倾向: '短促句号利落',
            音步偏好: '自然均衡音步',
            语气助词补偿: '按需偶用',
          },
          语域: null,
          礼貌: null,
          行为: null,
          评价: null,
          裁剪: null,
          扩展: null,
          结构: null,
          词汇: null,
        })
      }
      if (阶段 === '事件内容规划') {
        return schema.parse(ir.内容.导出快照())
      }
      if (阶段 === '话语片段规划') {
        return schema.parse(ir.话语.导出快照())
      }
      throw new Error(`未预期的阶段: ${阶段}`)
    },
  }

  let 任务描述 = '早上进办公室和同事打招呼'
  let 模式列表: 题目类型[] = ['article', 'dialogue', 'rewrite']
  for (let 模式 of 模式列表) {
    记录提示 = []
    await 规划流水线({
      模型: 假模型,
      写作任务: 任务描述,
      题目类型: 模式,
      人设: 测试风格参数示例.人设,
      理论: 理论参数集Schema.parse({
        语域: null,
        内容: null,
        话语: null,
        礼貌: null,
        行为: null,
        评价: null,
        裁剪: null,
        扩展: null,
        结构: null,
        词汇: null,
        韵律: null,
      }),
      参考例句: [],
      温度: 0.3,
    })
    let 规划用户提示 = 记录提示.find((项) => 项.阶段 === '流水线规划')?.用户 ?? ''

    let 内容理论 = new 内容构建理论({
      模型: 假模型,
      参数: { 事件颗粒度: '均衡叙事', 闲笔数量区间: [1, 2], 转写去修辞: true },
    })
    await 内容理论.应用({ 提示任务: 任务描述, 题目类型: 模式 })
    let 内容用户提示 = 记录提示.find((项) => 项.阶段 === '事件内容规划')?.用户 ?? ''

    let 话语理论 = new 话语组织理论({
      人设: 测试风格参数示例.人设,
      模型: 假模型,
      参数: { 叙事推进偏好: '允许插叙回望', 段落合并倾向: '短段明快' },
    })
    await 话语理论.应用({ 提示任务: 任务描述, 内容: ir.内容, 题目类型: 模式 })
    let 话语用户提示 = 记录提示.find((项) => 项.阶段 === '话语片段规划')?.用户 ?? ''

    let 模式IR = { ...ir, 题目类型: 模式 }
    let 清单 = 编译IR渲染清单(模式IR, 测试风格参数示例)
    let 正文提示 = 构造全篇正文提示(清单, 任务描述, 测试风格参数示例, 模式)
    let 系统提示 = 构造任务模式成文系统提示(模式)

    if (模式 === 'article') {
      assert.match(规划用户提示, /文章 \/ 短文 \(article\)/)
      assert.match(内容用户提示, /现场感官细节/)
      assert.match(话语用户提示, /文章 \/ 短文 \(article\)/)
      assert.match(清单, /【体裁模式】文章 \/ 短文 \(article\)/)
      assert.match(正文提示, /【体裁要求：文章 \/ 短文 \(article\)】/)
      assert.match(系统提示, /完成自然的中文作品/)
    } else if (模式 === 'dialogue') {
      assert.match(规划用户提示, /对话 \/ 台词 \(dialogue\)/)
      assert.match(规划用户提示, /不是需要回应或照抄的一句话/)
      assert.match(内容用户提示, /不建造以说、问、回应、提起、开口等说话动作为谓词的事件/)
      assert.match(内容用户提示, /闲笔只能是说话人顺口说出的旁支话题/)
      assert.match(话语用户提示, /一次开口中的自然停顿/)
      assert.match(清单, /【体裁模式】对话 \/ 台词 \(dialogue\)/)
      assert.match(正文提示, /只包含说话人在该情境中说出口的话/)
      assert.match(系统提示, /写出说话人在给定情境中说出口的中文话语/)
    } else {
      assert.match(规划用户提示, /改写 \/ 转写 \(rewrite\)/)
      assert.match(内容用户提示, /都必须来自原文或素材/)
      assert.match(内容用户提示, /概念隐喻字面化与去修辞抽提/)
      assert.match(话语用户提示, /依据原文的信息层次与逻辑先后/)
      assert.match(清单, /【体裁模式】改写 \/ 转写 \(rewrite\)/)
      assert.match(正文提示, /完整保留原文的核心信息与事实/)
      assert.match(系统提示, /忠实转写原文/)
    }
  }
})

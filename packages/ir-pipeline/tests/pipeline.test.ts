import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 叠加IR } from '../src/model/ir/ir.js'
import { 评价与级差理论 } from '../src/model/theories/appraisal-theory.js'
import { 韵律封装理论 } from '../src/model/theories/prosody-theory.js'
import { 言语行为理论 } from '../src/model/theories/speech-act-theory.js'
import { 构造完整IR示例, 测试韵律参数示例, 测试风格参数示例 } from '../test-support/candidate-cases.js'

await test('韵律封装理论依据上游言语行为调和标点并在构造时校验句长区间', (): void => {
  let { ir } = 构造完整IR示例()
  let 提及 = ir.话语.获得提及('m')
  let 质问IR = 叠加IR(ir, {
    言语行为: 言语行为理论.从决策构造表(ir.话语, [{ 提及, 言语行为: '质问', 情绪强度: 0.8, 针对题元: '施事' }]),
  })
  let 质问产出 = 韵律封装理论.从决策构造表(质问IR.话语, 质问IR.言语行为, 质问IR.评价策略, 测试韵律参数示例, [
    {
      提及,
      语调单位数: 1,
      边界调型: '终结调',
      音步策略: '自然均衡音步',
      句首挂件: null,
      句尾助词: null,
      目标字数区间: [8, 18],
      结尾标点: '。',
    },
  ])
  assert.equal(质问产出.get(提及)?.结尾标点, '？')

  let 低力度感叹IR = 叠加IR(ir, {
    言语行为: 言语行为理论.从决策构造表(ir.话语, [{ 提及, 言语行为: '感叹', 情绪强度: 0.4, 情绪极性: '正面' }]),
    评价策略: 评价与级差理论.从决策构造表(ir.话语, [
      { 提及, 态度类型: '情感', 介入方式: '独白断言', 级差力度: '低', 修饰方式: '零修饰白描', 目标修饰词: null },
    ]),
  })
  let 低力度产出 = 韵律封装理论.从决策构造表(
    低力度感叹IR.话语,
    低力度感叹IR.言语行为,
    低力度感叹IR.评价策略,
    测试韵律参数示例,
    [
      {
        提及,
        语调单位数: 1,
        边界调型: '终结调',
        音步策略: '自然均衡音步',
        句首挂件: null,
        句尾助词: null,
        目标字数区间: [8, 18],
        结尾标点: '。',
      },
    ],
  )
  assert.equal(低力度产出.get(提及)?.结尾标点, '。')

  let 假模型 = {
    调用JSON: async (): Promise<never> => {
      throw new Error('不应调用')
    },
  }
  assert.throws(
    () =>
      new 韵律封装理论({
        人设: 测试风格参数示例.人设,
        模型: 假模型,
        参数: { ...测试韵律参数示例, 典型句长区间: [20, 10] },
      }),
    /典型句长区间无效/,
  )
})

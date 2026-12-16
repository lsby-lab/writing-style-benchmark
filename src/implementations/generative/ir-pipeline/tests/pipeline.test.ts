import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 叠加IR } from '../model/ir/ir.js'
import { 韵律封装理论 } from '../model/theories/prosody-theory.js'
import { 言语行为理论 } from '../model/theories/speech-act-theory.js'
import { 构造完整IR示例 } from '../test-support/candidate-cases.js'

await test('韵律封装理论依据上游言语行为调和标点并在构造时校验句长区间', (): void => {
  let { ir } = 构造完整IR示例()
  let 提及 = ir.话语.获得提及('m')
  let 质问IR = 叠加IR(ir, { 言语行为: 言语行为理论.从决策构造表(ir.话语, [{ 提及, 言语行为: '质问', 情绪强度: 0.8 }]) })
  let 理论 = new 韵律封装理论({ 典型句长区间: [8, 18], 偏好结尾标点: '。' })
  let 产出 = 理论.应用(质问IR)
  assert.equal(产出.韵律封装.get(提及)?.结尾标点, '？')

  assert.throws(() => new 韵律封装理论({ 典型句长区间: [20, 10], 偏好结尾标点: '。' }), /典型句长区间无效/)
})

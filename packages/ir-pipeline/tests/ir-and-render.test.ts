import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 叠加IR, 导出IR快照 } from '../src/model/ir/ir.js'
import { 编译IR渲染清单 } from '../src/model/render/render-manifest.js'
import { 构造完整IR示例, 测试风格参数示例 } from '../test-support/candidate-cases.js'

await test('叠加IR支持行多态增量推进并安全覆盖同名字段', (): void => {
  let { ir } = 构造完整IR示例()
  let 更新后 = 叠加IR(ir, { 语域: { ...ir.语域, 语场话题: '新话题' } })
  assert.equal(更新后.语域.语场话题, '新话题')
  assert.equal(ir.语域.语场话题, '候车')
  assert.ok(导出IR快照(更新后) !== null)
})

await test('渲染清单编译支持全篇且对缺失可选注解自动跳过', (): void => {
  let { ir } = 构造完整IR示例()
  let 清单 = 编译IR渲染清单(ir, 测试风格参数示例)
  assert.match(清单, /【片段 s】/)
  assert.match(清单, /言语行为=/)

  let 残缺 = 叠加IR(ir, { 韵律封装: new Map() })
  let 残缺清单 = 编译IR渲染清单(残缺, 测试风格参数示例)
  assert.match(残缺清单, /言语行为=/)
  assert.doesNotMatch(残缺清单, /韵律=/)
})

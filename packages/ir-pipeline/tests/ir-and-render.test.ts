import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 叠加IR, 导出IR快照 } from '../src/model/ir/ir.js'
import { 编译IR渲染清单, 编译单片段渲染清单 } from '../src/model/pipeline/render-manifest.js'
import { 构造完整IR示例 } from '../test-support/candidate-cases.js'

await test('叠加IR支持行多态增量推进并安全覆盖同名字段', (): void => {
  let { ir } = 构造完整IR示例()
  let 更新后 = 叠加IR(ir, { 语境: { ...ir.语境, 语场话题: '新话题' } })
  assert.equal(更新后.语境.语场话题, '新话题')
  assert.equal(ir.语境.语场话题, '候车')
  assert.ok(导出IR快照(更新后) !== null)
})

await test('渲染清单编译支持全篇与单片段且对缺失注解立即报错', (): void => {
  let { ir } = 构造完整IR示例()
  let 清单 = 编译IR渲染清单(ir)
  assert.match(清单, /【片段 s】/)
  assert.match(清单, /言语行为=/)

  let 片段 = ir.话语.获得片段列表()[0]
  assert.ok(片段 !== undefined)
  let 单段 = 编译单片段渲染清单(ir, 片段)
  assert.match(单段, /【片段 s】/)

  let 残缺 = 叠加IR(ir, { 韵律封装: new Map() })
  assert.throws(() => 编译IR渲染清单(残缺), /缺少渲染必需的表达注解/)
})

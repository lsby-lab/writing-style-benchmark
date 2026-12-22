import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 合并写作IR, 导出写作IR快照 } from '../src/model/ir/ir.js'
import { 编译渲染清单 } from '../src/model/render/render-manifest.js'
import { 构造完整IR示例 } from '../test-support/candidate-cases.js'

await test('合并写作IR合并各节点产物并拒绝同一槽位的重复写入', (): void => {
  let { ir } = 构造完整IR示例()
  let 基础 = { 任务摘要: ir.任务摘要, 发声者: ir.发声者 }
  let 合并后 = 合并写作IR(基础, [{ 内容: ir.内容, 讲述: ir.讲述 }, { 言语行为: ir.言语行为 }])
  assert.equal(合并后.言语行为?.size, 1)
  assert.ok(导出写作IR快照(合并后) !== null)
  let 言语行为 = ir.言语行为
  assert.ok(言语行为 !== undefined)
  let 另一份 = new Map([...言语行为].map(([提及, 注解]) => [提及, { ...注解 }]))
  assert.throws(() => 合并写作IR(基础, [{ 言语行为: ir.言语行为 }, { 言语行为: 另一份 }]), /同一位置被写入两次/)
})

await test('渲染清单按节拍与话语单元编译，并跳过未启用的理论', (): void => {
  let { ir } = 构造完整IR示例()
  let 清单 = 编译渲染清单(ir)
  assert.match(清单, /【节拍 s】/)
  assert.match(清单, /话语单元 u/)
  assert.match(清单, /言语行为=/)

  let 残缺清单 = 编译渲染清单({ ...ir, 韵律封装: undefined })
  assert.match(残缺清单, /言语行为=/)
  assert.doesNotMatch(残缺清单, /韵律=/)
})

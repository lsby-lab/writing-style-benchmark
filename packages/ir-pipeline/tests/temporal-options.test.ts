import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 内容模型 } from '../src/model/ir/content-model.js'
import { 构造完整IR示例 } from '../test-support/candidate-cases.js'

await test('时间参照查询覆盖子范围、隔离返回集合并拒绝其他内容的同名范围', (): void => {
  let 原内容 = 构造完整IR示例().ir.内容
  let 数据 = 原内容.导出快照()
  数据.时间范围列表.push({ key: 'life', 说明: '包含现在的人生' }, { key: 'other', 说明: '无关时期' })
  数据.范围包含.push({ 外key: 'life', 内key: 'now' })
  let 内容 = new 内容模型(数据)
  let 参照们 = 内容.获得范围内事件(内容.获得时间范围('life'))
  assert.deepEqual(
    参照们.map((事件) => 事件.key),
    ['wait'],
  )
  assert.equal(参照们[0], 内容.获得事件('wait'))
  assert.equal(Object.isFrozen(参照们), true)
  assert.equal(内容.获得范围内事件(内容.获得时间范围('other')).length, 0)
  assert.throws(() => 内容.获得范围内事件(原内容.获得时间范围('now')), /不属于当前内容模型/)
})

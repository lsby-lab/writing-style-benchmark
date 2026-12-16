import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 正文核对 } from '../model/domain/body-audit.js'
import { 构造分段核对示例 } from '../test-support/audit-cases.js'

await test('分段核对全部覆盖后才提交，乱序返回仍按计划保存，查询不能修改任务', (): void => {
  let { 候选, ir, 首段, 次段 } = 构造分段核对示例()
  let 核对 = new 正文核对(候选, ir)
  assert.equal(Object.isFrozen(核对.获得片段key列表()), true)
  核对.收录片段('s2', 次段)
  assert.equal(候选.获得核对状态(), '待核对')
  assert.throws(() => 核对.完成(), /尚未覆盖片段 s/)
  核对.收录片段('s', 首段)
  核对.完成()
  assert.equal(候选.获得核对状态(), '通过')
  assert.deepEqual(
    候选.导出快照().当前.核对?.片段核对.map((项) => 项.片段key),
    ['s', 's2'],
  )
  assert.throws(() => 核对.完成(), /已经结束/)
})

await test('片段核对拒绝重复、串片段和伪证据，失败保留未确定状态供修订', (): void => {
  let { 候选, ir, 首段, 次段 } = 构造分段核对示例()
  let 核对 = new 正文核对(候选, ir)
  assert.throws(() => 核对.收录片段('s', 次段), /只返回当前片段/)
  let 伪造 = structuredClone(首段)
  let 证据 = 伪造.片段核对[0]?.断言[0]?.证据
  assert.ok(证据 !== undefined)
  证据.原文 = '伪造'
  assert.throws(() => 核对.收录片段('s', 伪造), /证据与正文不符/)
  核对.收录片段('s', 首段)
  assert.throws(() => 核对.收录片段('s', 首段), /已有核对结果/)
  核对.失败('片段 s2 输出被截断')
  assert.equal(候选.获得核对状态(), '未确定')
  assert.equal(候选.导出快照().当前.核对, null)
  assert.match(候选.导出快照().当前.问题.join(), /s2.*截断/)
  候选.修订(候选.获得结构())
  assert.equal(候选.导出快照().历史[0]?.核对状态, '未确定')
})

await test('候选修订使进行中的核对失效，旧片段结果不得跨版本提交', (): void => {
  let { 候选, ir, 首段, 次段 } = 构造分段核对示例()
  let 核对 = new 正文核对(候选, ir)
  核对.收录片段('s', 首段)
  候选.修订(候选.获得结构())
  assert.throws(() => 核对.收录片段('s2', 次段), /版本已失效/)
  assert.throws(() => 核对.完成(), /版本已失效/)
  assert.equal(候选.获得核对状态(), '待核对')
})

await test('核对开始时即拒绝另一个同名话语计划的IR', (): void => {
  let 当前 = 构造分段核对示例()
  let 其他 = 构造分段核对示例()
  assert.throws(() => new 正文核对(当前.候选, 其他.ir), /不属于同一话语计划/)
})

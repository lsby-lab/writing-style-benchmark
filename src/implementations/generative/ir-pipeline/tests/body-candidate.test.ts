import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 构造候选示例 } from '../test-support/candidate-cases.js'
import { 构造倒序示例 } from '../test-support/candidate-order-cases.js'

await test('正文候选拒绝伪造证据和遗漏片段核对', (): void => {
  let { ir, 候选, 核对 } = 构造候选示例()
  let 断言 = 核对.片段核对[0]?.断言[0]
  assert.ok(断言 !== undefined)
  断言.证据.原文 = '车来了。'
  assert.throws(() => 候选.应用核对(核对, ir), /证据与正文不符/)
  assert.equal(候选.获得核对状态(), '待核对')
  核对.片段核对 = []
  assert.throws(() => 候选.应用核对(核对, ir))
})

await test('正文修订失效已有核对并保存历史，旧版本不得复用', (): void => {
  let { ir, 候选, 核对 } = 构造候选示例()
  候选.应用核对(核对, ir)
  assert.equal(候选.获得核对状态(), '通过')
  候选.修订(候选.获得结构())
  assert.equal(候选.获得版本(), 2)
  assert.equal(候选.获得核对状态(), '待核对')
  assert.equal(候选.导出快照().历史[0]?.核对状态, '通过')
  assert.throws(() => 候选.应用核对(核对, ir), /版本不符/)
})

await test('独立证据识别新增完成事件后拒绝交付，无法判断保持独立状态', (): void => {
  let { ir, 候选, 核对 } = 构造候选示例(1, '车来了。')
  let 断言 = 核对.片段核对[0]?.断言[0]
  assert.ok(断言 !== undefined)
  断言.结论 = '新增事实'
  断言.说明 = '正文把尚在等待的到站擅自完成'
  候选.应用核对(核对, ir)
  assert.equal(候选.获得核对状态(), '违规')
  候选.修订(候选.获得结构())
  核对.版本 = 2
  断言.结论 = '未确定'
  候选.应用核对(核对, ir)
  assert.equal(候选.获得核对状态(), '未确定')
})

await test('仅用修辞自报不能替代事件核对，真实修辞可随事实核对通过', (): void => {
  let { ir, 候选, 核对 } = 构造候选示例(1, '我等车。钟像老会计。')
  let 段 = 核对.片段核对[0]
  let 断言 = 段?.断言[0]
  assert.ok(段 !== undefined && 断言 !== undefined)
  断言.类型 = '修辞细节'
  assert.throws(() => 候选.应用核对(核对, ir), /遗漏保留的提及/)
  断言.类型 = '叙事事实'
  断言.证据 = { 起始: 0, 结束: 4, 原文: '我等车。' }
  段.断言.push({ ...断言, 类型: '修辞细节', 提及key: null, 证据: { 起始: 4, 结束: 10, 原文: '钟像老会计。' } })
  候选.应用核对(核对, ir)
  assert.equal(候选.获得核对状态(), '通过')
})

await test('超出正文长度的证据区间不能利用slice截断通过', (): void => {
  let { ir, 候选, 核对 } = 构造候选示例()
  let 断言 = 核对.片段核对[0]?.断言[0]
  assert.ok(断言 !== undefined)
  断言.证据.结束 = 999
  assert.throws(() => 候选.应用核对(核对, ir), /证据与正文不符/)
  assert.equal(候选.获得核对状态(), '待核对')
})

await test('同版本违规结论不得被第二份一致核对覆盖', (): void => {
  let { ir, 候选, 核对 } = 构造候选示例()
  let 断言 = 核对.片段核对[0]?.断言[0]
  assert.ok(断言 !== undefined)
  断言.结论 = '事实冲突'
  候选.应用核对(核对, ir)
  断言.结论 = '一致'
  assert.throws(() => 候选.应用核对(核对, ir), /已有核对结果/)
  assert.equal(候选.获得核对状态(), '违规')
})

await test('正文同段主线倒序即使每条事实单独一致也不能通过，局部回望允许倒序引用', (): void => {
  let 主线 = 构造倒序示例(false)
  主线.候选.应用核对(主线.核对, 主线.ir)
  assert.equal(主线.候选.获得核对状态(), '违规')
  assert.match(主线.候选.导出快照().当前.问题.join(';'), /证据顺序违背事件先后/)
  let 回望 = 构造倒序示例(true)
  回望.候选.应用核对(回望.核对, 回望.ir)
  assert.equal(回望.候选.获得核对状态(), '通过')
})

await test('已然时体一致仍须核对持续与完成阶段', (): void => {
  let { ir, 候选, 核对 } = 构造倒序示例(true)
  let 断言 = 核对.片段核对[0]?.断言[0]
  assert.ok(断言 !== undefined)
  assert.equal(断言.时体, '已然')
  断言.呈现阶段 = '完成'
  候选.应用核对(核对, ir)
  assert.equal(候选.获得核对状态(), '违规')
  assert.match(候选.导出快照().当前.问题.join(';'), /呈现阶段发生变化/)
})

await test('标题必须单行，避免后续标题行被算入正文', (): void => {
  let { 候选 } = 构造候选示例()
  let 结构 = 候选.获得结构()
  结构.标题 = '标题\n假装正文'
  assert.throws(() => 候选.修订(结构), /标题须单行/)
  assert.equal(候选.获得版本(), 1)
})

await test('已知先后的不同事件共用重叠证据时不能确认顺序通过', (): void => {
  let { ir, 候选, 核对 } = 构造倒序示例(false)
  let 段 = 核对.片段核对[0]
  assert.ok(段 !== undefined)
  for (let 断言 of 段.断言) 断言.证据 = { 起始: 0, 结束: 8, 原文: '我离开。我等车。' }
  候选.应用核对(核对, ir)
  assert.equal(候选.获得核对状态(), '未确定')
})

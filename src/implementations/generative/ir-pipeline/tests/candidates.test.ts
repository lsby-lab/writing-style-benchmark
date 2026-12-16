import { 语言形式生成目标 } from '@lsby/lens-box-language-form-lens'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 正文候选 } from '../model/domain/body-candidate.js'
import { 生成候选集 } from '../model/realization/candidates.js'
import { 构造候选示例 } from '../test-support/candidate-cases.js'

await test('候选按正文口径检查篇幅，未知核对和违规作品不能获选', (): void => {
  let { ir, 候选, 核对 } = 构造候选示例(1, '我 等车。')
  let 集合 = new 生成候选集(
    new 语言形式生成目标({ 句长倾向: '短句为主', 虚词密度倾向: '偏低', 停顿节奏倾向: '短促句号利落' }),
    { 最小字数: 4, 最大字数: 4 },
    [1, 20],
  )
  集合.收录(候选)
  assert.throws(() => 集合.获得最佳候选(), /没有忠实/)
  候选.应用核对(核对, ir)
  assert.equal(集合.获得最佳候选().字数, 4)
  let 不合格 = new 正文候选({
    序号: 2,
    结构: { 标题: '标题', 片段列表: [{ 片段key: 's', 正文: '车来了。' }] },
    话语: ir.获得话语(),
    题目类型: 'article',
  })
  let 错误核对 = structuredClone(核对)
  错误核对.序号 = 2
  let 断言 = 错误核对.片段核对[0]?.断言[0]
  assert.ok(断言 !== undefined)
  断言.证据 = { 起始: 0, 结束: 4, 原文: '车来了。' }
  断言.结论 = '新增事实'
  不合格.应用核对(错误核对, ir)
  集合.收录(不合格)
  assert.equal(集合.获得最佳候选().序号, 1)
  不合格.修订(不合格.获得结构())
  错误核对.版本 = 2
  断言.结论 = '未确定'
  不合格.应用核对(错误核对, ir)
  assert.equal(集合.获得最佳候选().序号, 1)
})

await test('批量核对先完整验证，后项损坏不会提前写入前项状态', (): void => {
  let { ir, 候选, 核对 } = 构造候选示例()
  let 第二 = new 正文候选({ 序号: 2, 结构: 候选.获得结构(), 话语: ir.获得话语(), 题目类型: 'article' })
  let 集合 = new 生成候选集(
    new 语言形式生成目标({ 句长倾向: '短句为主', 虚词密度倾向: '偏低', 停顿节奏倾向: '短促句号利落' }),
    null,
    [1, 20],
  )
  集合.收录(候选)
  集合.收录(第二)
  assert.throws(() => 集合.应用批量核对({ 候选核对: [核对, { ...核对, 序号: 2, 版本: 3 }] }, ir), /版本不符/)
  assert.equal(候选.获得核对状态(), '待核对')
  assert.equal(第二.获得核对状态(), '待核对')
})

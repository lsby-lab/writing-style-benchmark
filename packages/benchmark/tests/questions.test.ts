import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 作者 } from '../src/engine/data/authors.js'
import T01 from '../src/questions/tasks/T01.js'
import T02 from '../src/questions/tasks/T02.js'
import T03 from '../src/questions/tasks/T03.js'
import T04 from '../src/questions/tasks/T04.js'
import T05 from '../src/questions/tasks/T05.js'
import T06 from '../src/questions/tasks/T06.js'

await test('题目保留完整要求，出题不修改作者原文', () => {
  let 题目们 = [T01, T02, T03, T04, T05, T06]
  assert.equal(new Set(题目们.map((题) => 题.导出().id)).size, 题目们.length)
  for (let 题 of 题目们) {
    let 数据 = 题.导出()
    assert.ok(数据.input.length > 0 && 数据.min > 0 && 数据.max >= 数据.min)
  }
  assert.match(T05.导出().input, /放水片刻后再使用/)
  let 资料 = { 姓名: 作者.朱光潜, 文章: [{ 标题: '小文', 正文: '原文' }] }
  let 输入 = T02.出题(资料)
  assert.equal(输入.写作任务, T02.导出().input)
  let 文章 = 输入.作者.文章[0]
  assert.ok(文章 !== undefined)
  文章.正文 = '修改'
  assert.equal(资料.文章[0]?.正文, '原文')
  assert.equal(T02.导出().id, 'T02')
  assert.equal(T03.导出().kind, 'dialogue')
})

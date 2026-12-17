import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 正文候选 } from '../src/model/ir/body-candidate.js'
import { 构造完整IR示例 } from '../test-support/candidate-cases.js'

await test('正文候选校验标题单行与片段严格对齐', (): void => {
  let { ir, 候选 } = 构造完整IR示例('我等车。')
  assert.equal(候选.获得正文(), '候车\n\n我等车。')

  assert.throws(
    () =>
      new 正文候选({
        结构: { 标题: '第一行\n第二行', 片段列表: [{ 片段key: 's', 正文: '我等车。' }] },
        话语: ir.话语,
        题目类型: 'article',
        输出标题: true,
        段落分隔符: '\n\n',
      }),
    /标题须单行/,
  )

  assert.throws(
    () =>
      new 正文候选({
        结构: { 标题: '候车', 片段列表: [{ 片段key: 'wrong', 正文: '我等车。' }] },
        话语: ir.话语,
        题目类型: 'article',
        输出标题: true,
        段落分隔符: '\n\n',
      }),
    /应为 s，实际为 wrong/,
  )
})

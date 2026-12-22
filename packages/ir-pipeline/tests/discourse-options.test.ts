import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 内容模型 } from '../src/model/ir/content-model.js'
import { 话语计划 } from '../src/model/ir/discourse-plan.js'
import { 规划错误 } from '../src/model/ir/plan-errors.js'
import { 构造完整IR示例 } from '../test-support/candidate-cases.js'

await test('习惯重复事件的阶段错误给出命题类型、当前值与具体合法阶段', (): void => {
  let { ir } = 构造完整IR示例()
  let 数据 = ir.讲述.获得话语().导出快照()
  let 提及 = 数据.片段列表[0]?.提及列表[0]
  assert.ok(提及 !== undefined)
  提及.时体 = '习惯重复'
  提及.呈现阶段 = '不适用'
  assert.throws(
    () => new 话语计划(ir.内容, 数据),
    (错误: unknown): boolean =>
      错误 instanceof 规划错误 && /命题 p，类型 事件断言，当前值 不适用；合法选项：起始、持续、完成/.test(错误.message),
  )
})

await test('一般判断的阶段错误仅推荐不适用', (): void => {
  let { ir } = 构造完整IR示例()
  let 内容数据 = ir.内容.导出快照()
  内容数据.命题列表 = [{ key: 'p', 类型: '一般判断', 算子: [], 语义: { 谓词: '等待', 论元: [] } }]
  let 数据 = ir.讲述.获得话语().导出快照()
  let 提及 = 数据.片段列表[0]?.提及列表[0]
  assert.ok(提及 !== undefined)
  提及.呈现阶段 = '完成'
  assert.throws(() => new 话语计划(new 内容模型(内容数据), 数据), /类型 一般判断，当前值 完成；合法选项：不适用/)
})

await test('未声明包含的范围切换提供转场选项，不把共同父当直接包含', (): void => {
  let { ir } = 构造完整IR示例()
  let 内容数据 = ir.内容.导出快照()
  内容数据.时间范围列表.push({ key: 'parent', 说明: '共同父' }, { key: 'other', 说明: '另一时段' })
  内容数据.范围包含.push({ 外key: 'parent', 内key: 'now' }, { 外key: 'parent', 内key: 'other' })
  内容数据.命题列表 = [{ key: 'p', 类型: '一般判断', 算子: [], 语义: { 谓词: '等待', 论元: [] } }]
  let 数据 = ir.讲述.获得话语().导出快照()
  let 首段 = 数据.片段列表[0]
  let 提及 = 首段?.提及列表[0]
  assert.ok(首段 !== undefined && 提及 !== undefined)
  首段.参照事件key = null
  提及.呈现阶段 = '不适用'
  数据.片段列表.push({
    ...structuredClone(首段),
    key: 'next',
    时间范围key: 'other',
    进入方式: { 类型: '细化' },
    提及列表: [{ ...提及, key: 'repeat', 叙述用途: '复提' }],
  })
  assert.throws(
    () => new 话语计划(new 内容模型(内容数据), 数据),
    (错误: unknown): boolean => {
      assert.ok(错误 instanceof 规划错误)
      assert.match(错误.message, /当前片段 next\/other/)
      assert.match(错误.message, /实际关系：先后未定，未声明包含/)
      let 建议 = 错误.message.split('合法选项：')[1]
      assert.ok(建议 !== undefined)
      assert.match(建议, /"类型":"转场"/)
      assert.doesNotMatch(建议, /"类型":"细化"|"类型":"返回"/)
      return true
    },
  )
})

await test('父子范围的合法选项同时过滤全局进度倒退，返回选项保留栈顶key', (): void => {
  let { ir } = 构造完整IR示例()
  let 内容数据 = ir.内容.导出快照()
  内容数据.时间范围列表.push({ key: 'life', 说明: '人生' }, { key: 'young', 说明: '少年' })
  内容数据.范围包含.push({ 外key: 'life', 内key: 'now' }, { 外key: 'life', 内key: 'young' })
  内容数据.范围先后.push({ 先key: 'young', 后key: 'now' })
  内容数据.命题列表 = [{ key: 'p', 类型: '一般判断', 算子: [], 语义: { 谓词: '等待', 论元: [] } }]
  let 数据 = ir.讲述.获得话语().导出快照()
  let 首段 = 数据.片段列表[0]
  let 提及 = 首段?.提及列表[0]
  assert.ok(首段 !== undefined && 提及 !== undefined)
  首段.参照事件key = null
  提及.呈现阶段 = '不适用'
  let 概括 = {
    ...structuredClone(首段),
    key: 'parent',
    时间范围key: 'life',
    进入方式: { 类型: '概括' } as const,
    提及列表: [{ ...提及, key: 'parent', 叙述用途: '复提' } as const],
  }
  let 倒退 = {
    ...structuredClone(首段),
    key: 'young',
    时间范围key: 'young',
    进入方式: { 类型: '细化' } as const,
    提及列表: [{ ...提及, key: 'young', 叙述用途: '复提' } as const],
  }
  数据.片段列表.push(概括, 倒退)
  assert.throws(() => new 话语计划(new 内容模型(内容数据), 数据), /早于主线已进入范围.*合法选项：\[\]/s)
  数据.片段列表 = [
    首段,
    { ...倒退, 进入方式: { 类型: '回忆' } },
    {
      ...structuredClone(首段),
      key: 'return',
      进入方式: { 类型: '返回', 返回片段key: 'wrong' },
      提及列表: [{ ...提及, key: 'return', 叙述用途: '复提' }],
    },
  ]
  assert.throws(() => new 话语计划(new 内容模型(内容数据), 数据), /合法选项：.*"类型":"返回","返回片段key":"s"/s)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 内容模型 } from '../model/domain/content-model.js'
import { 话语计划 } from '../model/domain/discourse-plan.js'
import { 规划错误 } from '../model/domain/plan-errors.js'
import { 内容传输Schema, type 内容传输数据 } from '../model/planning/content-schema.js'
import type { 话语计划传输数据 } from '../model/planning/discourse-schema.js'

type 片段 = 话语计划传输数据['片段列表'][number]
type 提及 = 片段['提及列表'][number]
function 内容数据(): 内容传输数据 {
  return {
    核心话题: '等待',
    实体列表: [
      { key: '我', 概念原型: '我', 实体类别: '人称' },
      { key: '母亲', 概念原型: '母亲', 实体类别: '人称' },
    ],
    时间范围列表: ['当前', '往年', '童年', '这些年'].map((key) => ({ key, 说明: key })),
    事件列表: ['早', '晚', '未知', '往年早', '往年晚', '童年'].map((key) => ({
      key,
      核心发生: { 谓词: '等待', 论元: [{ 角色: '施事', 实体key: key === '童年' ? '母亲' : '我' }] },
      时间范围key: key.startsWith('往年') ? '往年' : key === '童年' ? '童年' : '当前',
    })),
    命题列表: ['早', '晚', '未知', '往年早', '往年晚', '童年'].map((key) => ({
      key,
      类型: '事件断言',
      事件key: key,
      算子: [],
    })),
    事件先后: [
      { 先key: '早', 后key: '晚' },
      { 先key: '往年早', 后key: '往年晚' },
    ],
    范围先后: [
      { 先key: '童年', 后key: '往年' },
      { 先key: '往年', 后key: '当前' },
    ],
    范围包含: [
      { 外key: '这些年', 内key: '当前' },
      { 外key: '这些年', 内key: '往年' },
      { 外key: '这些年', 内key: '童年' },
    ],
    内容关系列表: [],
  }
}
function m(key: string, 命题key: string, 用途: 提及['叙述用途'] = '首次呈现'): 提及 {
  return { key, 命题key, 叙述用途: 用途, 时体: '已然', 呈现阶段: '完成', 时间视角: { 类型: '主线' } }
}
function s(key: string, 参照: string, 进入方式: 片段['进入方式'], 提及列表: 提及[]): 片段 {
  return {
    key,
    时间范围key: 参照.startsWith('往年') ? '往年' : 参照 === '童年' ? '童年' : '当前',
    参照事件key: 参照,
    视角主体key: '我',
    进入方式,
    目标字数: [10, 30],
    提及列表,
  }
}
function 当前内容(): 内容模型 {
  let d = 内容数据()
  d.命题列表 = d.命题列表.filter((x) => ['早', '晚', '未知'].includes(x.key))
  return new 内容模型(d)
}
function 嵌套(): 话语计划传输数据 {
  return {
    片段列表: [
      s('当前', '晚', { 类型: '开篇' }, [m('1', '早'), m('2', '晚'), m('3', '未知')]),
      s('往年', '往年晚', { 类型: '回忆' }, [m('4', '往年早'), m('5', '往年晚')]),
      s('童年', '童年', { 类型: '回忆' }, [m('6', '童年')]),
      s('返往年', '往年晚', { 类型: '返回', 返回片段key: '往年' }, [m('7', '往年晚', '复提')]),
      s('返当前', '晚', { 类型: '返回', 返回片段key: '当前' }, [m('8', '晚', '复提')]),
    ],
    关系列表: [],
  }
}
await test('三节点事件和范围传递，未知顺序保持未定', (): void => {
  let d = 内容数据()
  d.事件先后.push({ 先key: '晚', 后key: '未知' })
  let c = new 内容模型(d)
  assert.equal(c.事件先于(c.获得事件('早'), c.获得事件('未知')), true)
  assert.equal(c.范围先于(c.获得时间范围('童年'), c.获得时间范围('当前')), true)
  let u = new 内容模型(内容数据())
  assert.equal(u.事件先于(u.获得事件('早'), u.获得事件('未知')), false)
  assert.equal(u.事件先于(u.获得事件('未知'), u.获得事件('早')), false)
})
await test('事件核心发生唯一保存参与者且拒绝命题重复事实字段', (): void => {
  let d = 内容数据()
  let c = new 内容模型(d)
  let p = c.获得命题('童年')
  assert.equal(c.获得命题语义(p), c.获得事件('童年').核心发生)
  assert.equal(c.获得命题语义(p).论元表.施事, c.获得实体('母亲'))
  let bad = { ...d, 命题列表: [{ key: '坏', 类型: '事件断言', 事件key: '童年', 算子: [], 谓词: '父亲交表' }] }
  assert.throws(() => new 内容模型(内容传输Schema.parse(bad)), /Unrecognized key/)
})
await test('拒绝先后环、包含环及包含与先后矛盾', (): void => {
  let d = 内容数据()
  d.事件先后.push({ 先key: '晚', 后key: '童年' })
  assert.throws(() => new 内容模型(d), /时间先后存在环/)
  d = 内容数据()
  d.范围包含.push({ 外key: '当前', 内key: '这些年' })
  assert.throws(() => new 内容模型(d), /时间先后存在环/)
  d = 内容数据()
  d.范围先后.push({ 先key: '这些年', 后key: '当前' })
  assert.throws(() => new 内容模型(d), /包含与先后冲突/)
})
await test('独立快照与非法反事实内容关系', (): void => {
  let d = 内容数据()
  let c = new 内容模型(d)
  c.导出快照().核心话题 = '修改'
  assert.equal(c.获得核心话题(), '等待')
  d.内容关系列表 = [{ 源key: '早', 目标key: '晚', 关系: '因果', 反事实: true }]
  assert.throws(() => new 内容模型(d), /反事实仅适用于条件关系/)
})
await test('未知参照不能绕过已推进的位置', (): void => {
  let c = 当前内容()
  let d: 话语计划传输数据 = {
    片段列表: [
      s('a', '晚', { 类型: '开篇' }, [m('1', '早'), m('2', '晚')]),
      s('b', '未知', { 类型: '承接' }, [m('3', '未知')]),
      s('c', '晚', { 类型: '承接' }, [m('4', '晚', '复提')]),
    ],
    关系列表: [],
  }
  assert.doesNotThrow(() => new 话语计划(c, d))
  let last = d.片段列表.at(-1)
  assert.ok(last !== undefined)
  last.参照事件key = '早'
  assert.throws(() => new 话语计划(c, d), /时间参照早于/)
})
await test('局部回望不推进主线，首次呈现过去事件合法', (): void => {
  let c = 当前内容()
  let 回望 = m('r', '早')
  回望.时间视角 = { 类型: '局部回望', 时间范围key: '当前', 参照事件key: '早' }
  let d: 话语计划传输数据 = {
    片段列表: [s('a', '晚', { 类型: '开篇' }, [m('1', '晚'), m('2', '未知'), 回望])],
    关系列表: [],
  }
  let p = new 话语计划(c, d)
  assert.equal(p.是局部回望(p.获得提及('r')), true)
  assert.equal(p.获得提及时间参照(p.获得提及('r')).参照事件, c.获得事件('早'))
  回望.时间视角 = { 类型: '主线' }
  assert.throws(() => new 话语计划(c, d), /倒退到早先事件/)
})
await test('嵌套回忆逐层返回，缺少返回与跳层返回均拒绝', (): void => {
  let c = new 内容模型(内容数据())
  let d = 嵌套()
  assert.equal(new 话语计划(c, d).获得片段列表().length, 5)
  let back = d.片段列表[3]
  assert.ok(back !== undefined)
  back.进入方式 = { 类型: '返回', 返回片段key: '当前' }
  assert.throws(() => new 话语计划(c, d), /必须回到最近一次/)
  let missing = 嵌套()
  missing.片段列表.pop()
  assert.throws(() => new 话语计划(c, missing), /缺少返回/)
})
await test('返回恢复内外层进度，拒绝较早参照', (): void => {
  let c = new 内容模型(内容数据())
  for (let [n, e] of [
    [3, '往年早'],
    [4, '早'],
  ] satisfies Array<[number, string]>) {
    let d = 嵌套()
    assert.doesNotThrow(() => new 话语计划(c, d))
    let p = d.片段列表[n]
    assert.ok(p !== undefined)
    p.参照事件key = e
    assert.throws(() => new 话语计划(c, d), /叙述参照倒退/)
  }
})
await test('一般判断跨片段合法，跨期状态按有效范围覆盖', (): void => {
  let d = 内容数据()
  d.命题列表.push(
    { key: '判断', 类型: '一般判断', 算子: [], 语义: { 谓词: '等待是一种姿态', 论元: [] } },
    { key: '状态', 类型: '时限状态', 算子: [], 语义: { 谓词: '走慢', 论元: [] }, 有效范围key: '这些年' },
  )
  let c = new 内容模型(d)
  let plan = 嵌套()
  let first = plan.片段列表[0]
  assert.ok(first !== undefined)
  first.提及列表.push(
    { ...m('j', '判断'), 时体: '恒常', 呈现阶段: '不适用' },
    { ...m('st', '状态'), 时体: '恒常', 呈现阶段: '不适用' },
  )
  assert.doesNotThrow(() => new 话语计划(c, plan))
  let state = d.命题列表.find((p) => p.key === '状态')
  assert.ok(state?.类型 === '时限状态')
  state.有效范围key = '童年'
  assert.throws(() => new 话语计划(new 内容模型(d), plan), /状态有效范围未覆盖/)
})
await test('批量报告多个提及错误且不生成半有效计划', (): void => {
  let c = 当前内容()
  let d: 话语计划传输数据 = {
    片段列表: [s('a', '早', { 类型: '开篇' }, [m('1', '早'), m('2', '晚'), m('3', '未知')])],
    关系列表: [],
  }
  let first = d.片段列表[0]
  assert.ok(first !== undefined)
  first.提及列表.push(m('4', '不存在'))
  assert.throws(
    () => new 话语计划(c, d),
    (e: unknown): boolean =>
      e instanceof 规划错误 &&
      e.问题列表.length === 2 &&
      e.问题列表.some((p) => p.位置.includes('2')) &&
      e.问题列表.some((p) => p.位置.includes('4')),
  )
})
await test('无事件时包含下推仍拒绝范围先后矛盾', (): void => {
  let d = 内容数据()
  d.事件列表 = []
  d.命题列表 = [{ key: 'j', 类型: '一般判断', 语义: { 谓词: '观察', 论元: [] }, 算子: [] }]
  d.时间范围列表 = ['A', 'a', 'B', 'b'].map((key) => ({ key, 说明: key }))
  d.范围包含 = [
    { 外key: 'A', 内key: 'a' },
    { 外key: 'B', 内key: 'b' },
  ]
  d.范围先后 = [
    { 先key: 'A', 后key: 'B' },
    { 先key: 'b', 后key: 'a' },
  ]
  d.事件先后 = []
  assert.throws(() => new 内容模型(d), /时间先后存在环/)
})
await test('过去持续事件合法，静态命题必须使用不适用阶段', (): void => {
  let d = 内容数据()
  d.命题列表 = [
    { key: '早', 类型: '事件断言', 事件key: '早', 算子: [] },
    { key: '判断', 类型: '一般判断', 语义: { 谓词: '等待是一种姿态', 论元: [] }, 算子: [] },
  ]
  let c = new 内容模型(d)
  let 持续 = m('继续', '早')
  持续.呈现阶段 = '持续'
  let 判断 = m('判断', '判断')
  判断.呈现阶段 = '不适用'
  判断.时体 = '恒常'
  let plan: 话语计划传输数据 = { 片段列表: [s('a', '晚', { 类型: '开篇' }, [持续, 判断])], 关系列表: [] }
  assert.equal(new 话语计划(c, plan).获得提及('继续').呈现阶段, '持续')
  判断.呈现阶段 = '完成'
  assert.throws(() => new 话语计划(c, plan), /呈现阶段与命题类型不一致/)
  判断.呈现阶段 = '不适用'
  持续.呈现阶段 = '不适用'
  assert.throws(() => new 话语计划(c, plan), /呈现阶段与命题类型不一致/)
})

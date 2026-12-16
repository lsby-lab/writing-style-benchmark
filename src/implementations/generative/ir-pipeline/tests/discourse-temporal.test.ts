import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 内容模型 } from '../model/domain/content-model.js'
import { 话语计划 } from '../model/domain/discourse-plan.js'
import { 规划错误 } from '../model/domain/plan-errors.js'
import type { 话语计划传输数据 } from '../model/planning/discourse-schema.js'

type 片段 = 话语计划传输数据['片段列表'][number]
function 内容(): 内容模型 {
  return new 内容模型({
    核心话题: '等待',
    实体列表: [{ key: '我', 概念原型: '我', 实体类别: '人称' }],
    时间范围列表: ['人生', '少年', '成年'].map((key) => ({ key, 说明: key })),
    范围包含: [
      { 外key: '人生', 内key: '少年' },
      { 外key: '人生', 内key: '成年' },
    ],
    范围先后: [{ 先key: '少年', 后key: '成年' }],
    事件列表: ['写信', '收信', '回望'].map((key) => ({
      key,
      核心发生: { 谓词: key, 论元: [] },
      时间范围key: key === '回望' ? '成年' : '少年',
    })),
    事件先后: [{ 先key: '写信', 后key: '收信' }],
    内容关系列表: [],
    命题列表: ['写信', '收信', '回望'].map((key) => ({ key, 类型: '事件断言', 事件key: key, 算子: [] })),
  })
}
function 片段值(key: string, 范围: string, 参照: string, 进入方式: 片段['进入方式'], 命题: string): 片段 {
  return {
    key,
    时间范围key: 范围,
    参照事件key: 参照,
    视角主体key: '我',
    进入方式,
    目标字数: [10, 30],
    提及列表: [
      { key, 命题key: 命题, 叙述用途: '首次呈现', 时体: '已然', 呈现阶段: '完成', 时间视角: { 类型: '主线' } },
    ],
  }
}
await test('父子范围细化概括保留进度，不能借父范围倒退', (): void => {
  let d: 话语计划传输数据 = {
    片段列表: [
      片段值('a', '人生', '写信', { 类型: '开篇' }, '写信'),
      片段值('b', '少年', '收信', { 类型: '细化' }, '收信'),
      片段值('c', '人生', '回望', { 类型: '概括' }, '回望'),
    ],
    关系列表: [],
  }
  assert.equal(new 话语计划(内容(), d).获得片段列表().length, 3)
  let last = d.片段列表[2]
  assert.ok(last !== undefined)
  last.参照事件key = '写信'
  assert.throws(() => new 话语计划(内容(), d), /倒退|时间参照早于/)
})
await test('父范围回望可使用子范围的真实早期锚点，不能回望未来事件', (): void => {
  let d: 话语计划传输数据 = { 片段列表: [片段值('a', '成年', '回望', { 类型: '开篇' }, '回望')], 关系列表: [] }
  let a = d.片段列表[0]
  assert.ok(a !== undefined)
  a.提及列表.push(
    {
      key: 'b',
      命题key: '写信',
      叙述用途: '首次呈现',
      时体: '已然',
      呈现阶段: '完成',
      时间视角: { 类型: '局部回望', 时间范围key: '人生', 参照事件key: '收信' },
    },
    {
      key: 'c',
      命题key: '收信',
      叙述用途: '首次呈现',
      时体: '已然',
      呈现阶段: '完成',
      时间视角: { 类型: '局部回望', 时间范围key: '少年', 参照事件key: '收信' },
    },
  )
  assert.doesNotThrow(() => new 话语计划(内容(), d))
  a.参照事件key = '写信'
  a.时间范围key = '人生'
  assert.throws(() => new 话语计划(内容(), d), /回望|晚于参照/)
})
await test('片段错误批量定位并保留未返回诊断，非法片段不污染后续提及', (): void => {
  let d: 话语计划传输数据 = {
    片段列表: [
      片段值('a', '成年', '回望', { 类型: '开篇' }, '回望'),
      片段值('b', '少年', '写信', { 类型: '回忆' }, '写信'),
      片段值('c', '人生', '收信', { 类型: '承接' }, '收信'),
      片段值('d', '不存在', '收信', { 类型: '转场' }, '收信'),
    ],
    关系列表: [],
  }
  assert.throws(
    () => new 话语计划(内容(), d),
    (e: unknown): boolean =>
      e instanceof 规划错误 &&
      e.问题列表.some((p) => p.位置.includes('c') && p.原因.includes('概括')) &&
      e.问题列表.some((p) => p.位置.includes('d')) &&
      e.问题列表.some((p) => p.原因.includes('缺少返回')),
  )
})

await test('细化概括拒绝相同、无关与错误方向范围，父子转场须显式分类', (): void => {
  for (let 类型 of ['细化', '概括'] satisfies Array<'细化' | '概括'>) {
    for (let 范围 of ['人生', '少年', '成年']) {
      let start = 类型 === '细化' ? '少年' : '人生'
      let d: 话语计划传输数据 = {
        片段列表: [
          片段值('a', start, '写信', { 类型: '开篇' }, '写信'),
          片段值('b', 范围, 范围 === '成年' ? '回望' : '收信', { 类型 }, '收信'),
        ],
        关系列表: [],
      }
      if ((类型 === '概括' && 范围 === '人生') || (类型 === '细化' && 范围 === '少年') || 范围 !== start)
        assert.throws(() => new 话语计划(内容(), d))
    }
  }
  let d: 话语计划传输数据 = {
    片段列表: [
      片段值('a', '人生', '写信', { 类型: '开篇' }, '写信'),
      片段值('b', '少年', '收信', { 类型: '转场' }, '收信'),
    ],
    关系列表: [],
  }
  assert.throws(() => new 话语计划(内容(), d), /细化或概括/)
})
await test('未知顺序锚点和父范围中的未来事件不能被当成回望', (): void => {
  let d: 话语计划传输数据 = { 片段列表: [片段值('a', '少年', '写信', { 类型: '开篇' }, '写信')], 关系列表: [] }
  let a = d.片段列表[0]
  assert.ok(a !== undefined)
  a.提及列表.push({
    key: 'future',
    命题key: '收信',
    叙述用途: '首次呈现',
    时体: '已然',
    呈现阶段: '完成',
    时间视角: { 类型: '局部回望', 时间范围key: '人生', 参照事件key: '写信' },
  })
  assert.throws(() => new 话语计划(内容(), d), /主线参照 写信.*命题 收信/)
})
await test('非法前片段不替换为更早合法邻接，后续反馈标明依赖失败', (): void => {
  let d: 话语计划传输数据 = {
    片段列表: [
      片段值('a', '不存在', '写信', { 类型: '开篇' }, '写信'),
      片段值('b', '少年', '收信', { 类型: '承接' }, '收信'),
    ],
    关系列表: [],
  }
  assert.throws(
    () => new 话语计划(内容(), d),
    (e: unknown): boolean =>
      e instanceof 规划错误 &&
      e.问题列表.some((p) => p.位置.includes('b') && p.原因.includes('依赖前片段失败')) &&
      e.问题列表.every((p) => p.原因.includes('首片段必须') === false),
  )
})
await test('无事件参照的父子范围绕路仍保留范围进度', (): void => {
  let c = 内容().导出快照()
  c.命题列表 = [{ key: '判断', 类型: '一般判断', 算子: [], 语义: { 谓词: '等待', 论元: [] } }]
  let first = 片段值('a', '人生', '写信', { 类型: '开篇' }, '判断')
  first.参照事件key = null
  let mention = first.提及列表[0]
  assert.ok(mention !== undefined)
  mention.呈现阶段 = '不适用'
  let make = (key: string, 范围: string, 类型: '细化' | '概括'): 片段 => ({
    ...structuredClone(first),
    key,
    时间范围key: 范围,
    进入方式: { 类型 },
    提及列表: [{ ...mention, key, 叙述用途: '复提' }],
  })
  let d: 话语计划传输数据 = {
    片段列表: [first, make('b', '成年', '细化'), make('c', '人生', '概括'), make('d', '少年', '细化')],
    关系列表: [],
  }
  assert.throws(() => new 话语计划(new 内容模型(c), d), /早于主线已进入范围/)
  c.范围先后 = []
  assert.doesNotThrow(() => new 话语计划(new 内容模型(c), d))
})

await test('静态null主线允许已知更早范围回望，未知顺序不伪造更早锚点', (): void => {
  let c = 内容().导出快照()
  c.命题列表 = [
    { key: '判断', 类型: '一般判断', 算子: [], 语义: { 谓词: '等待', 论元: [] } },
    { key: '写信', 类型: '事件断言', 事件key: '写信', 算子: [] },
  ]
  let a = 片段值('a', '成年', '回望', { 类型: '开篇' }, '判断')
  a.参照事件key = null
  let j = a.提及列表[0]
  assert.ok(j !== undefined)
  j.呈现阶段 = '不适用'
  a.提及列表.push({
    key: 'r',
    命题key: '写信',
    叙述用途: '首次呈现',
    时体: '已然',
    呈现阶段: '完成',
    时间视角: { 类型: '局部回望', 时间范围key: '少年', 参照事件key: '写信' },
  })
  let d: 话语计划传输数据 = { 片段列表: [a], 关系列表: [] }
  assert.doesNotThrow(() => new 话语计划(new 内容模型(c), d))
  c.范围先后 = []
  c.事件先后 = []
  a.时间范围key = '少年'
  a.参照事件key = '收信'
  assert.throws(() => new 话语计划(new 内容模型(c), d), /明确更早/)
})

await test('前段失败仍同轮核对后段独立的提及错误', (): void => {
  let a = 片段值('a', '少年', '写信', { 类型: '开篇' }, '写信')
  let m = a.提及列表[0]
  assert.ok(m !== undefined)
  m.呈现阶段 = '不适用'
  let b = 片段值('b', '少年', '收信', { 类型: '承接' }, '不存在')
  assert.throws(
    () => new 话语计划(内容(), { 片段列表: [a, b], 关系列表: [] }),
    (e: unknown): boolean =>
      e instanceof 规划错误 &&
      e.问题列表.some((p) => p.位置.includes('a/提及') && p.原因.includes('呈现阶段')) &&
      e.问题列表.some((p) => p.位置.includes('b/提及') && p.原因.includes('不存在')),
  )
})

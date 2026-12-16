import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 内容模型 } from '../src/model/ir/content-model.js'
import { 话语计划 } from '../src/model/ir/discourse-plan.js'
import { 评价与级差理论 } from '../src/model/theories/appraisal-theory.js'
import { 信息裁剪理论 } from '../src/model/theories/information-trimming-theory.js'
import { 词汇映射理论 } from '../src/model/theories/lexical-mapping-theory.js'
import { 礼貌策略理论 } from '../src/model/theories/politeness-theory.js'
import { 言语行为理论 } from '../src/model/theories/speech-act-theory.js'

function 双提及场景(): { 内容: 内容模型; 话语: 话语计划 } {
  let 内容 = new 内容模型({
    核心话题: '茶',
    实体列表: [{ key: 'me', 概念原型: '我', 实体类别: '人称' }],
    时间范围列表: [{ key: 't1', 说明: '早晨' }],
    事件列表: [
      { key: 'drink', 时间范围key: 't1', 核心发生: { 谓词: '喝茶', 论元: [{ 角色: '施事', 实体key: 'me' }] } },
    ],
    命题列表: [{ key: 'p1', 类型: '事件断言', 事件key: 'drink', 算子: [] }],
    事件先后: [],
    范围先后: [],
    范围包含: [],
    内容关系列表: [],
  })
  let 话语 = new 话语计划(内容, {
    片段列表: [
      {
        key: 's1',
        时间范围key: 't1',
        参照事件key: 'drink',
        视角主体key: 'me',
        进入方式: { 类型: '开篇' },
        目标字数: [5, 20],
        提及列表: [
          {
            key: 'm1',
            命题key: 'p1',
            叙述用途: '首次呈现',
            时体: '已然',
            呈现阶段: '完成',
            时间视角: { 类型: '主线' },
          },
          { key: 'm2', 命题key: 'p1', 叙述用途: '复提', 时体: '已然', 呈现阶段: '完成', 时间视角: { 类型: '主线' } },
        ],
      },
    ],
    关系列表: [],
  })
  return { 内容, 话语 }
}

await test('信息裁剪理论校验表达覆盖，拒绝全部省略与合并成环', (): void => {
  let { 内容, 话语 } = 双提及场景()
  let m1 = 话语.获得提及('m1')
  let m2 = 话语.获得提及('m2')

  let 合法 = 信息裁剪理论.从决策构造表(内容, 话语, [
    { 提及: m1, 保留该提及: true, 省略题元列表: [], 并入目标提及key: null },
    { 提及: m2, 保留该提及: false, 省略题元列表: [], 并入目标提及key: null },
  ])
  assert.equal(合法.get(m1)?.保留该提及, true)
  assert.equal(合法.get(m2)?.保留该提及, false)

  assert.throws(
    () =>
      信息裁剪理论.从决策构造表(内容, 话语, [
        { 提及: m1, 保留该提及: false, 省略题元列表: [], 并入目标提及key: null },
        { 提及: m2, 保留该提及: false, 省略题元列表: [], 并入目标提及key: null },
      ]),
    /全部提及丢失/,
  )

  assert.throws(
    () =>
      信息裁剪理论.从决策构造表(内容, 话语, [
        { 提及: m1, 保留该提及: true, 省略题元列表: [], 并入目标提及key: 'm2' },
        { 提及: m2, 保留该提及: true, 省略题元列表: [], 并入目标提及key: 'm1' },
      ]),
    /形成环/,
  )
})

await test('礼貌、言语行为与词汇映射理论拒绝重复、缺失与非法替换', (): void => {
  let { 内容, 话语 } = 双提及场景()
  let m1 = 话语.获得提及('m1')
  let m2 = 话语.获得提及('m2')

  assert.equal(礼貌策略理论.计算面子负担度(0.2, 0.5, '低') > 0, true)
  assert.throws(
    () => 礼貌策略理论.从决策构造表(话语, [{ 提及: m1, 面子威胁度: '低', 策略: '直接无缓冲' }]),
    /缺少提及 m2/,
  )
  assert.throws(
    () =>
      言语行为理论.从决策构造表(话语, [
        { 提及: m1, 言语行为: '断言', 情绪强度: 1.5 },
        { 提及: m2, 言语行为: '断言', 情绪强度: 0.5 },
      ]),
    /\[0, 1\]/,
  )
  assert.throws(
    () =>
      词汇映射理论.从决策构造表(内容, 话语, [
        { 提及: m1, 谓词目标词: null, 实体词替换: [{ 原概念: '不存在', 目标词: '他' }] },
        { 提及: m2, 谓词目标词: null, 实体词替换: [] },
      ]),
    /无效或重复的实体词替换/,
  )
})

await test('评价与级差理论校验修饰方式与目标修饰词一致性', (): void => {
  let { 话语 } = 双提及场景()
  let m1 = 话语.获得提及('m1')
  let m2 = 话语.获得提及('m2')

  assert.throws(
    () =>
      评价与级差理论.从决策构造表(话语, [
        {
          提及: m1,
          态度类型: '鉴赏',
          介入方式: '独白断言',
          级差力度: '中',
          修饰方式: '具象感官修饰',
          目标修饰词: null,
        },
        {
          提及: m2,
          态度类型: '无显性评价',
          介入方式: '独白断言',
          级差力度: '低',
          修饰方式: '零修饰白描',
          目标修饰词: null,
        },
      ]),
    /必须提供具体目标修饰词/,
  )

  assert.throws(
    () =>
      评价与级差理论.从决策构造表(话语, [
        {
          提及: m1,
          态度类型: '无显性评价',
          介入方式: '留白试探',
          级差力度: '低',
          修饰方式: '零修饰白描',
          目标修饰词: '微凉',
        },
        {
          提及: m2,
          态度类型: '无显性评价',
          介入方式: '独白断言',
          级差力度: '低',
          修饰方式: '零修饰白描',
          目标修饰词: null,
        },
      ]),
    /零修饰白描时不得设置目标修饰词/,
  )
})

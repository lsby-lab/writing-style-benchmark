import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 内容模型 } from '../model/domain/content-model.js'
import { 话语计划, type 命题提及 } from '../model/domain/discourse-plan.js'
import { 形式化IR } from '../model/domain/ir.js'
import { 语用方案 } from '../model/domain/pragmatic-plan.js'
import type { 语用决策数据 } from '../model/planning/pragmatic-schema.js'
import { 编译IR渲染清单 } from '../model/realization/render-manifest.js'
import { 默认风格参数 } from '../model/runtime/config.js'

function 构造提及示例(): { ir: 形式化IR; 首次: 命题提及; 回顾: 命题提及; 决策: 语用决策数据 } {
  let 内容 = new 内容模型({
    核心话题: '等待列车',
    实体列表: [
      { key: 'me', 概念原型: '我', 实体类别: '人称' },
      { key: 'train', 概念原型: '列车', 实体类别: '事物' },
    ],
    时间范围列表: [{ key: 'journey', 说明: '当前旅途' }],
    事件列表: [
      {
        key: 'waiting',
        时间范围key: 'journey',
        核心发生: {
          谓词: '等待',
          论元: [
            { 角色: '施事', 实体key: 'me' },
            { 角色: '受事', 实体key: 'train' },
          ],
        },
      },
    ],
    命题列表: [{ key: 'wait', 类型: '事件断言', 事件key: 'waiting', 算子: [] }],
    范围包含: [],
    事件先后: [],
    范围先后: [],
    内容关系列表: [],
  })
  let 话语 = new 话语计划(内容, {
    片段列表: [
      {
        key: 'opening',
        时间范围key: 'journey',
        参照事件key: 'waiting',
        视角主体key: 'me',
        进入方式: { 类型: '开篇' },
        目标字数: [10, 20],
        提及列表: [
          {
            key: 'first',
            命题key: 'wait',
            叙述用途: '首次呈现',
            时间视角: { 类型: '主线' },
            呈现阶段: '持续',
            时体: '进行',
          },
        ],
      },
      {
        key: 'closing',
        时间范围key: 'journey',
        参照事件key: 'waiting',
        视角主体key: 'me',
        进入方式: { 类型: '承接' },
        目标字数: [10, 20],
        提及列表: [
          {
            key: 'recall',
            命题key: 'wait',
            叙述用途: '复提',
            时间视角: { 类型: '主线' },
            呈现阶段: '完成',
            时体: '已然',
          },
        ],
      },
    ],
    关系列表: [],
  })
  let ir = new 形式化IR({
    内容,
    话语,
    语境: {
      语场话题: '等待列车',
      语式媒介: '独白',
      说话人: 内容.获得实体('me'),
      听话人: 内容.获得实体('me'),
      权力差: 0,
      社交距离: 0.5,
    },
  })
  let 决策: 语用决策数据 = {
    提及决策: 话语
      .获得提及列表()
      .map((提及) => ({
        提及key: 提及.key,
        保留该提及: true,
        并入目标提及key: null,
        省略题元列表: [],
        面子威胁度: '低',
        礼貌策略: '直接无缓冲',
        言语行为: '断言',
        情绪强度: 0.5,
        谓词目标词: null,
        实体词替换: [],
      })),
  }
  return { ir, 首次: 话语.获得提及('first'), 回顾: 话语.获得提及('recall'), 决策 }
}

function 获得示例决策(数据: 语用决策数据, key: string): 语用决策数据['提及决策'][number] {
  let 项 = 数据.提及决策.find((决策) => 决策.提及key === key)
  if (项 === undefined) throw new Error(`示例缺少语用决策：${key}`)
  return 项
}

await test('同一命题首次呈现与回顾共享事件身份且分别执行语用决策', async (): Promise<void> => {
  let { ir, 首次, 回顾, 决策 } = 构造提及示例()
  let 首次决策 = 获得示例决策(决策, 首次.key)
  let 回顾决策 = 获得示例决策(决策, 回顾.key)
  首次决策.谓词目标词 = '等着'
  首次决策.实体词替换 = [{ 原概念: '列车', 目标词: '慢车' }]
  回顾决策.谓词目标词 = '苦等'
  回顾决策.实体词替换 = [{ 原概念: '列车', 目标词: '那趟车' }]
  回顾决策.言语行为 = '质问'
  回顾决策.礼貌策略 = '嘴硬缓冲'
  let 完成 = await ir.完成注解(new 语用方案(ir, 决策, 默认风格参数).创建注解节点())
  let 第一份 = 完成.获得提及注解(首次)
  let 第二份 = 完成.获得提及注解(回顾)
  let 列车 = ir.获得内容().获得实体('train')

  assert.notEqual(首次, 回顾)
  assert.equal(首次.命题, 回顾.命题)
  assert.equal(ir.获得内容().获得命题事件(首次.命题), ir.获得内容().获得事件('waiting'))
  assert.equal(ir.获得内容().获得命题事件(回顾.命题), ir.获得内容().获得命题事件(首次.命题))
  assert.ok(第一份.词汇映射 !== undefined && 第二份.词汇映射 !== undefined)
  assert.equal(第一份.词汇映射.谓词目标词, '等着')
  assert.equal(第二份.词汇映射.谓词目标词, '苦等')
  assert.equal(第一份.词汇映射.实体目标词表.get(列车), '慢车')
  assert.equal(第二份.词汇映射.实体目标词表.get(列车), '那趟车')
  assert.equal(第一份.礼貌策略?.策略, '直接无缓冲')
  assert.equal(第二份.礼貌策略?.策略, '嘴硬缓冲')
  assert.equal(第一份.韵律封装?.结尾标点, '。')
  assert.equal(第二份.韵律封装?.结尾标点, '？')
  assert.deepEqual(ir.获得提及注解(首次), {})
  let 清单 = 编译IR渲染清单(完成)
  assert.match(清单, /提及 first：命题=wait，事件=waiting，用途=首次呈现/)
  assert.match(清单, /提及 recall：命题=wait，事件=waiting，用途=复提/)
  assert.match(清单, /慢车\[train\]/)
  assert.match(清单, /那趟车\[train\]/)
})

await test('省略一次提及仍保留命题的另一份表达，全部省略则拒绝方案', async (): Promise<void> => {
  let { ir, 首次, 回顾, 决策 } = 构造提及示例()
  获得示例决策(决策, 首次.key).保留该提及 = false
  let 方案 = new 语用方案(ir, 决策, 默认风格参数)
  let 完成 = await ir.完成注解(方案.创建注解节点())
  assert.doesNotThrow((): void => 完成.校验表达覆盖())
  assert.match(编译IR渲染清单(完成), /提及 first：本次省略/)
  assert.match(编译IR渲染清单(完成), /提及 recall：命题=wait，事件=waiting/)
  获得示例决策(决策, 回顾.key).保留该提及 = false
  assert.throws((): 语用方案 => new 语用方案(ir, 决策, 默认风格参数), /命题 wait 的全部提及丢失/)
})

let 非法决策情况: Array<{ 名称: string; 修改: (数据: 语用决策数据) => void; 错误: RegExp }> = [
  {
    名称: '遗漏提及',
    修改: (数据): void => {
      数据.提及决策.pop()
    },
    错误: /缺少提及 recall 的语用决策/,
  },
  {
    名称: '重复提及',
    修改: (数据): void => {
      数据.提及决策.push(structuredClone(获得示例决策(数据, 'first')))
    },
    错误: /重复的语用决策：first/,
  },
  {
    名称: '未知提及',
    修改: (数据): void => {
      获得示例决策(数据, 'first').提及key = 'missing'
    },
    错误: /不存在的提及：missing/,
  },
  {
    名称: '未知替换实体',
    修改: (数据): void => {
      获得示例决策(数据, 'first').实体词替换 = [{ 原概念: '飞机', 目标词: '航班' }]
    },
    错误: /无效或重复的实体词替换/,
  },
  {
    名称: '重复替换实体',
    修改: (数据): void => {
      获得示例决策(数据, 'first').实体词替换 = [
        { 原概念: '列车', 目标词: '慢车' },
        { 原概念: '列车', 目标词: '快车' },
      ]
    },
    错误: /无效或重复的实体词替换/,
  },
  {
    名称: '省略不存在的题元',
    修改: (数据): void => {
      获得示例决策(数据, 'first').省略题元列表 = ['工具']
    },
    错误: /无效或重复的省略题元/,
  },
  {
    名称: '跨片段合并',
    修改: (数据): void => {
      获得示例决策(数据, 'first').并入目标提及key = 'recall'
    },
    错误: /只能在同一片段内合并/,
  },
  {
    名称: '未知合并目标',
    修改: (数据): void => {
      获得示例决策(数据, 'first').并入目标提及key = 'missing'
    },
    错误: /不存在的提及：missing/,
  },
]

for (let 情况 of 非法决策情况) {
  await test(`语用方案拒绝${情况.名称}`, (): void => {
    let { ir, 决策 } = 构造提及示例()
    assert.doesNotThrow((): 语用方案 => new 语用方案(ir, 决策, 默认风格参数))
    情况.修改(决策)
    assert.throws((): 语用方案 => new 语用方案(ir, 决策, 默认风格参数), 情况.错误)
  })
}

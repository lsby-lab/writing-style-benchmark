import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 内容模型 } from '../model/domain/content-model.js'
import { 话语计划, type 命题提及 } from '../model/domain/discourse-plan.js'
import { 形式化IR, type 礼貌策略注解, type 言语行为注解 } from '../model/domain/ir.js'
import { 注解流水线, type 通用注解节点 } from '../model/domain/pipeline.js'

function 构造示例IR(): { ir: 形式化IR; 首次: 命题提及; 回顾: 命题提及 } {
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
  return { ir, 首次: 话语.获得提及('first'), 回顾: 话语.获得提及('recall') }
}

function 构造礼貌节点(提及列表: readonly 命题提及[], id: string): 通用注解节点 {
  return {
    节点id: id,
    读取槽位: [],
    写入槽位: '礼貌策略',
    执行: (): ReadonlyMap<命题提及, 礼貌策略注解> =>
      new Map(提及列表.map((提及) => [提及, { 面子威胁度: '低', 策略: '直接无缓冲' }])),
  }
}

await test('流水线在执行前拒绝缺失依赖与重复写入', async (): Promise<void> => {
  let { ir } = 构造示例IR()
  let 节点 = 构造礼貌节点(ir.获得话语().获得提及列表(), '礼貌')
  assert.doesNotThrow((): 注解流水线 => new 注解流水线([节点]))
  assert.throws((): 注解流水线 => new 注解流水线([{ ...节点, 读取槽位: ['言语行为'] }]), /依赖尚未产出的槽位 言语行为/)
  assert.throws((): 注解流水线 => new 注解流水线([节点, { ...节点, 节点id: '重复礼貌' }]), /重复写入槽位：礼貌策略/)
  assert.throws((): 注解流水线 => new 注解流水线([节点, { ...节点 }]), /重复节点：礼貌/)

  let 完成 = await ir.完成注解([节点])
  await assert.rejects((): Promise<形式化IR> => 完成.完成注解([节点]), /已有槽位 礼貌策略/)
  await assert.rejects(
    (): Promise<形式化IR> => ir.执行注解节点({ ...节点, 读取槽位: ['言语行为'] }),
    /缺少读取槽位 言语行为/,
  )
})

await test('节点遗漏提及或返回其他计划的同名提及时立即拒绝', async (): Promise<void> => {
  let { ir, 首次, 回顾 } = 构造示例IR()
  let 节点 = 构造礼貌节点([首次, 回顾], '礼貌')
  let 完成 = await ir.完成注解([节点])
  assert.equal(完成.获得提及注解(回顾).礼貌策略?.策略, '直接无缓冲')
  await assert.rejects((): Promise<形式化IR> => ir.完成注解([构造礼貌节点([首次], '遗漏')]), /缺少提及 recall 的产出/)

  let 外部 = 构造示例IR()
  assert.equal(外部.首次.key, 首次.key)
  assert.notEqual(外部.首次, 首次)
  await assert.rejects(
    (): Promise<形式化IR> => ir.完成注解([构造礼貌节点([首次, 回顾, 外部.首次], '外部提及')]),
    /返回未知提及 first/,
  )
})

await test('后续节点修改读取的注解副本不会覆盖前置节点的注解', async (): Promise<void> => {
  let { ir, 首次, 回顾 } = 构造示例IR()
  let 完成 = await ir.完成注解([
    构造礼貌节点([首次, 回顾], '礼貌'),
    {
      节点id: '观察并修改副本',
      读取槽位: ['礼貌策略'],
      写入槽位: '言语行为',
      执行: (输入): ReadonlyMap<命题提及, 言语行为注解> => {
        let 注解 = 输入.已有注解.get(首次)?.礼貌策略
        assert.ok(注解 !== undefined)
        注解.策略 = '嘴硬缓冲'
        return new Map([
          [首次, { 行为: '断言', 确定度: 0.5 }],
          [回顾, { 行为: '断言', 确定度: 0.5 }],
        ])
      },
    },
  ])
  assert.equal(完成.获得提及注解(首次).礼貌策略?.策略, '直接无缓冲')
  assert.deepEqual(ir.获得提及注解(首次), {})
})

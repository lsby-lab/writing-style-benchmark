import assert from 'node:assert/strict'
import { test } from 'node:test'
import { z } from 'zod'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../src/model/pipeline/pipeline-node.js'
import { 流水线 } from '../src/model/pipeline/pipeline.js'
import { 节点注册表 } from '../src/runtime/node-registry.js'
import { 流水线规划器 } from '../src/runtime/pipeline-planner.js'

let 空参数Schema = z.object({}).strict()

class 模拟内容节点 extends 流水线节点<Record<string, never>> {
  public override readonly 说明书: 节点说明书 = {
    标识: '模拟内容',
    依据: '测试用',
    解决的问题: '测试入口',
    适用情形: '测试',
    输入: { 形态: '自然语言' },
    输出: { 形态: '中间表示', 槽位: ['发声者们', '世界'] },
  }
  public override readonly 最多修复次数 = 1

  public constructor() {
    super(空参数Schema, {})
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    let 文本 = this.要求自然语言(输入)
    return Promise.resolve({
      形态: '中间表示',
      ir: { 任务摘要: 文本, 发声者们: [{ 名称: '我', 描述: '观察者', 类别: '叙述者' }] },
    })
  }

  protected override 检查(): readonly string[] {
    return []
  }

  protected override async 修复(_输入: 节点输入, 上次产出: 节点产出): Promise<节点产出> {
    return Promise.resolve(上次产出)
  }
}

class 模拟渲染节点 extends 流水线节点<Record<string, never>> {
  public override readonly 说明书: 节点说明书 = {
    标识: '模拟渲染',
    依据: '测试用',
    解决的问题: '测试出口',
    适用情形: '测试',
    输入: { 形态: '中间表示', 槽位: ['发声者们'] },
    输出: { 形态: '自然语言' },
  }
  public override readonly 最多修复次数 = 1

  public constructor() {
    super(空参数Schema, {})
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    let ir = this.要求中间表示(输入)
    return Promise.resolve({ 形态: '自然语言', 文本: `正文:${ir.发声者们.map((者) => 者.名称).join(',')}` })
  }

  protected override 检查(): readonly string[] {
    return []
  }

  protected override async 修复(_输入: 节点输入, 上次产出: 节点产出): Promise<节点产出> {
    return Promise.resolve(上次产出)
  }
}

await test('流水线自身支持无首尾约束的通用 DAG 与已有槽位注入执行', async (): Promise<void> => {
  let 仅中间 = new 流水线([{ 名称: '内容', 节点: new 模拟内容节点() }], [])
  let 结果1 = await 仅中间.执行({ 文本: '写一段话' })
  assert.equal(结果1.最终IR?.发声者们[0]?.名称, '我')

  let 修复片段 = new 流水线([{ 名称: '渲染', 节点: new 模拟渲染节点() }], [], new Set(['发声者们']))
  let 结果2 = await 修复片段.执行({
    文本: '写一段话',
    ir: { 任务摘要: '写一段话', 发声者们: [{ 名称: '我', 描述: '观察者', 类别: '叙述者' }] },
  })
  assert.equal(结果2.出口产出表.get('渲染')?.形态, '自然语言')
})

await test('流水线规划器检查出口形态与发声者约定一致性', async (): Promise<void> => {
  let 注册表 = new 节点注册表()
  let 假模型: 模型调用器 = {
    调用JSON: async <T>(_阶段: string, _系统: string, _用户: string, schema: z.ZodType<T>): Promise<T> =>
      schema.parse({
        思路: '先内容后叙事再加言语行为最后成文',
        节点列表: [
          {
            名称: '内容',
            类型: '内容构建',
            参数: {
              约定发声者列表: [{ 名称: '我', 类别: '叙述者' }],
              事件颗粒度: '均衡叙事',
              闲笔数量区间: null,
              转写去修辞: false,
            },
          },
          {
            名称: '大纲',
            类型: '叙事大纲',
            参数: { 叙事推进偏好: '线性顺叙', 节拍切分倾向: '自然均衡', 开场方式: '直入进展', 评议方式: '不作评议' },
          },
          { 名称: '话步', 类型: '话步规划', 参数: { 互动组织方式: '自然混合' } },
          {
            名称: '行为_我',
            类型: '言语行为',
            参数: { 发声者名称: '不存在的人', 语力偏好: '陈述为主', 情绪波动幅度: '克制平稳' },
          },
          { 名称: '成文', 类型: '成文渲染', 参数: { 输出标题: true, 成品格式: '散文，自然分段', 参照现有稿件: false } },
        ],
        边列表: [
          { 从: '内容', 到: '大纲' },
          { 从: '大纲', 到: '话步' },
          { 从: '话步', 到: '行为_我' },
          { 从: '行为_我', 到: '成文' },
        ],
      }),
  }

  let 规划器 = new 流水线规划器(注册表, 假模型, 假模型)
  await assert.rejects(() => 规划器.规划流水线({ 文本: '写一段话' }), /引用了未约定的发声者「不存在的人」/)
})

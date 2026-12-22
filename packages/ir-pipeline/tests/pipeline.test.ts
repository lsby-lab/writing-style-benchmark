import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 韵律封装理论 } from '../src/model/theories/prosody-theory.js'
import { 构造完整IR示例, 测试韵律参数示例 } from '../test-support/candidate-cases.js'

await test('韵律封装理论保留模型选择的标点，并校验句尾助词与句长区间', (): void => {
  let { ir } = 构造完整IR示例()
  let 提及 = ir.讲述.获得提及('m')
  let 目标 = [提及]
  let 决策 = {
    提及,
    语调单位数: 1,
    边界调型: '延续调' as const,
    音步策略: '自然均衡音步' as const,
    句尾助词: null,
    目标字数区间: [8, 18] as const,
    结尾标点: '，' as const,
  }
  assert.equal(韵律封装理论.从决策构造表(目标, 测试韵律参数示例, [决策]).get(提及)?.结尾标点, '，')
  assert.throws(
    () => 韵律封装理论.从决策构造表(目标, { ...测试韵律参数示例, 语气助词补偿: '禁用' }, [{ ...决策, 句尾助词: '吧' }]),
    /句尾助词须填 null/,
  )

  let 假模型 = {
    调用JSON: async (): Promise<never> => {
      throw new Error('不应调用')
    },
  }
  assert.throws(
    () => new 韵律封装理论({ 模型: 假模型, 参数: { ...测试韵律参数示例, 典型句长区间: [20, 10] } }),
    /典型句长区间无效/,
  )
})

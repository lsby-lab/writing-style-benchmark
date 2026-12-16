import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 批量语用决策Schema } from '../model/planning/pragmatic-schema.js'
import { 脱敏流水线配置, 默认风格参数 } from '../model/runtime/config.js'

await test('脱敏流水线配置隐藏非空密钥并剥离函数引用', (): void => {
  let 脱敏结果 = 脱敏流水线配置({
    模型: { 地址: 'http://127.0.0.1:11434/v1', 密钥: 'secret-api-key', 模型: 'test-model', 是否支持函数调用: true },
    候选数量: 3,
    风格参数: { ...默认风格参数 },
    调试回调: (): void => undefined,
  })

  assert.equal(脱敏结果.模型?.密钥, '***')
  assert.equal(脱敏结果.候选数量, 3)
  assert.equal('调试回调' in 脱敏结果, false)

  脱敏结果.风格参数?.典型句长区间.push(99)
  assert.deepEqual(默认风格参数.典型句长区间, [8, 18])

  let 空密钥结果 = 脱敏流水线配置({ 模型: { 地址: 'http://localhost', 密钥: '', 模型: 'local' } })
  assert.equal(空密钥结果.模型?.密钥, '')
})

await test('批量语用决策Schema校验合法与非法决策载荷', (): void => {
  let 合法 = 批量语用决策Schema.safeParse({
    提及决策: [
      {
        提及key: 'm_1',
        保留该提及: true,
        并入目标提及key: null,
        省略题元列表: ['施事'],
        面子威胁度: '低',
        礼貌策略: '直接无缓冲',
        言语行为: '断言',
        情绪强度: 0.5,
        谓词目标词: null,
        实体词替换: [{ 原概念: '茶杯', 目标词: '白瓷杯' }],
      },
    ],
  })
  assert.equal(合法.success, true)

  let 越界强度 = 批量语用决策Schema.safeParse({
    提及决策: [
      {
        提及key: 'm_1',
        保留该提及: true,
        并入目标提及key: null,
        省略题元列表: [],
        面子威胁度: '低',
        礼貌策略: '直接无缓冲',
        言语行为: '断言',
        情绪强度: 1.5,
        谓词目标词: null,
        实体词替换: [],
      },
    ],
  })
  assert.equal(越界强度.success, false)
})

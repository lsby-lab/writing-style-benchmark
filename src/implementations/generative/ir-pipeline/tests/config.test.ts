import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 脱敏流水线配置, 默认风格参数 } from '../model/runtime/config.js'

await test('脱敏流水线配置隐藏非空密钥并剥离函数引用', (): void => {
  let 脱敏结果 = 脱敏流水线配置({
    模型: { 地址: 'http://127.0.0.1:11434/v1', 密钥: 'secret-api-key', 模型: 'test-model', 是否支持函数调用: true },
    风格参数: { ...默认风格参数 },
    调试回调: (): void => undefined,
  })

  assert.equal(脱敏结果.模型?.密钥, '***')
  assert.equal('调试回调' in 脱敏结果, false)

  脱敏结果.风格参数?.典型句长区间.push(99)
  assert.deepEqual(默认风格参数.典型句长区间, [8, 18])

  let 空密钥结果 = 脱敏流水线配置({ 模型: { 地址: 'http://localhost', 密钥: '', 模型: 'local' } })
  assert.equal(空密钥结果.模型?.密钥, '')
})

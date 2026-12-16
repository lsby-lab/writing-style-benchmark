import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 合并风格参数, 脱敏流水线配置, 默认风格参数 } from '../src/model/runtime/config.js'

await test('脱敏流水线配置隐藏非空密钥并剥离函数引用', (): void => {
  let 脱敏结果 = 脱敏流水线配置({
    模型: { 地址: 'http://127.0.0.1:11434/v1', 密钥: 'secret-api-key', 模型: 'test-model', 是否支持函数调用: true },
    风格参数: structuredClone(默认风格参数),
    调试回调: (): void => undefined,
  })

  assert.equal(脱敏结果.模型?.密钥, '***')
  assert.equal('调试回调' in 脱敏结果, false)

  脱敏结果.风格参数?.韵律.典型句长区间.push(99)
  assert.deepEqual(默认风格参数.韵律.典型句长区间, [8, 18])

  let 空密钥结果 = 脱敏流水线配置({ 模型: { 地址: 'http://localhost', 密钥: '', 模型: 'local' } })
  assert.equal(空密钥结果.模型?.密钥, '')
})

await test('合并风格参数按理论分块合并覆盖与默认值', (): void => {
  let 合并结果 = 合并风格参数({
    角色名称: '观察员',
    评价: { 默认介入倾向: '留白试探' },
    韵律: { 典型句长区间: [10, 20] },
  })
  assert.equal(合并结果.角色名称, '观察员')
  let 评价 = 合并结果.评价
  assert.ok(评价 !== undefined)
  assert.equal(评价.默认介入倾向, '留白试探')
  assert.equal(评价.修饰克制度, '动词内化为主')
  assert.deepEqual(合并结果.韵律.典型句长区间, [10, 20])
  assert.equal(合并结果.韵律.偏好结尾标点, 默认风格参数.韵律.偏好结尾标点)
})

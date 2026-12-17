import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 脱敏流水线配置, 风格参数Schema, type 风格参数配置 } from '../src/model/runtime/config.js'

let 测试风格: 风格参数配置 = {
  人设: { 名称: '冷静观察者', 描述: '冷静克制、像一个清醒的观察者在记笔记' },
  理论: {
    语域: { 权力差: 0.2, 社交距离: 0.6, 语式媒介: '正式长文' },
    韵律: { 句长倾向: '短句为主', 典型句长区间: [8, 18], 偏好结尾标点: '。' },
  },
}

await test('脱敏流水线配置隐藏非空密钥并剥离函数引用', (): void => {
  let 脱敏结果 = 脱敏流水线配置({
    模型: { 地址: 'http://127.0.0.1:11434/v1', 密钥: 'secret-api-key', 模型: 'test-model', 是否支持函数调用: true },
    风格参数: structuredClone(测试风格),
    调试回调: (): void => undefined,
  })

  assert.equal(脱敏结果.模型?.密钥, '***')
  assert.equal('调试回调' in 脱敏结果, false)

  脱敏结果.风格参数.理论.韵律.典型句长区间.push(99)
  assert.deepEqual(测试风格.理论.韵律.典型句长区间, [8, 18])

  let 空密钥结果 = 脱敏流水线配置({
    模型: { 地址: 'http://localhost', 密钥: '', 模型: 'local' },
    风格参数: structuredClone(测试风格),
  })
  assert.equal(空密钥结果.模型?.密钥, '')
})

await test('风格参数Schema校验人设与理论分块必填约束', (): void => {
  let 解析结果 = 风格参数Schema.parse({
    人设: { 名称: '观察员', 描述: '冷静客观' },
    理论: {
      语域: { 权力差: 0, 社交距离: 0.5, 语式媒介: '正式长文' },
      评价: { 默认介入倾向: '留白试探' },
      韵律: { 句长倾向: '短句为主', 典型句长区间: [10, 20], 偏好结尾标点: '。' },
    },
  })
  assert.equal(解析结果.人设.名称, '观察员')
  assert.equal(解析结果.理论.评价?.默认介入倾向, '留白试探')
  assert.deepEqual(解析结果.理论.韵律.典型句长区间, [10, 20])
})

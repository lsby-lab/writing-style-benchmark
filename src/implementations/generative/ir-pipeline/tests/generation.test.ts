import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { z } from 'zod'
import { IR流水线实现, 逐段生成流水线 } from '../index.js'
import type { 内容传输数据 } from '../model/planning/content-schema.js'
import type { 话语计划传输数据 } from '../model/planning/discourse-schema.js'
import type { 语用决策数据 } from '../model/planning/pragmatic-schema.js'
import type { 正文结构 } from '../model/planning/realization-schema.js'
import type { 流水线调试详情 } from '../model/runtime/debug-types.js'

let 内容: 内容传输数据 = {
  核心话题: '候车',
  实体列表: [{ key: 'me', 概念原型: '我', 实体类别: '人称' }],
  时间范围列表: [{ key: 'now', 说明: '现在' }],
  事件列表: [{ key: 'wait', 时间范围key: 'now', 核心发生: { 谓词: '等待', 论元: [{ 角色: '施事', 实体key: 'me' }] } }],
  命题列表: [{ key: 'p', 类型: '事件断言', 事件key: 'wait', 算子: [] }],
  事件先后: [],
  范围先后: [],
  范围包含: [],
  内容关系列表: [],
}
let 话语: 话语计划传输数据 = {
  片段列表: [
    {
      key: 's',
      时间范围key: 'now',
      参照事件key: 'wait',
      视角主体key: 'me',
      进入方式: { 类型: '开篇' },
      目标字数: [5, 30],
      提及列表: [
        { key: 'm', 命题key: 'p', 叙述用途: '首次呈现', 时体: '进行', 呈现阶段: '持续', 时间视角: { 类型: '主线' } },
      ],
    },
  ],
  关系列表: [],
}
let 语用: 语用决策数据 = {
  提及决策: [
    {
      提及key: 'm',
      保留该提及: true,
      并入目标提及key: null,
      省略题元列表: [],
      面子威胁度: '低',
      礼貌策略: '直接无缓冲',
      言语行为: '断言',
      情绪强度: 0.5,
      谓词目标词: null,
      实体词替换: [],
    },
  ],
}
let 正确正文 = '我仍在等车。'
let 请求Schema = z.object({ messages: z.array(z.object({ role: z.string(), content: z.string() })) })

function 返回载荷(内容文本: string): string {
  return JSON.stringify({ choices: [{ message: { content: 内容文本 }, finish_reason: 'stop' }] })
}

async function 运行模拟(
  制造规划错误: boolean,
  使用逐段 = false,
): Promise<{ 正文: string | null; 记录: 流水线调试详情 }> {
  let 规划尝试 = 0
  let 服务器 = createServer((请求, 响应): void => {
    let 块: Buffer[] = []
    请求.on('data', (数据: Buffer): void => {
      块.push(数据)
    })
    请求.on('end', (): void => {
      let 载荷 = 请求Schema.parse(JSON.parse(Buffer.concat(块).toString('utf8')))
      let 提示 = 载荷.messages.find((m) => m.role === 'user')?.content ?? ''
      let 结果 = JSON.stringify({ 标题: '候车', 片段列表: [{ 片段key: 's', 正文: 正确正文 }] } satisfies 正文结构)
      if (提示.includes('这是全文第一段')) {
        结果 = JSON.stringify({ 标题: '候车', 正文: 正确正文 })
      } else if (提示.includes('按下列片段顺序讲述')) {
        结果 = JSON.stringify({ 标题: '候车', 片段列表: [{ 片段key: 's', 正文: 正确正文 }] } satisfies 正文结构)
      } else if (提示.includes('合法范围内参照事件')) {
        规划尝试 += 1
        if (制造规划错误 && 规划尝试 === 1) {
          let 错误片段 = [{ ...话语.片段列表[0], 参照事件key: 'missing-reference' }]
          结果 = JSON.stringify({ 片段列表: 错误片段, 关系列表: [] })
        } else {
          结果 = JSON.stringify(话语)
        }
      } else if (提示.includes('先构思完整')) {
        结果 = JSON.stringify(内容)
      } else if (提示.includes('面子威胁度')) {
        结果 = JSON.stringify(语用)
      }
      响应.setHeader('content-type', 'application/json')
      响应.end(返回载荷(结果))
    })
  })
  await new Promise<void>((resolve): void => {
    服务器.listen(0, '127.0.0.1', resolve)
  })
  let 地址 = 服务器.address()
  if (地址 === null || typeof 地址 === 'string') throw new Error('测试服务器地址无效')
  let 调试记录: 流水线调试详情 | undefined
  try {
    let 配置 = {
      模型: { 地址: `http://127.0.0.1:${地址.port}/v1`, 密钥: 'local', 模型: 'mock', 支持温度: false },
      调试回调: (详情: 流水线调试详情): void => {
        调试记录 = 详情
      },
    }
    let 实现 = 使用逐段 ? new 逐段生成流水线(配置) : new IR流水线实现(配置)
    let 正文 = await 实现.生成正文({ 写作任务: '写一篇等待。' })
    if (调试记录 === undefined) throw new Error('缺少调试记录')
    return { 正文, 记录: 调试记录 }
  } finally {
    服务器.close()
  }
}

await test('整篇直出流水线完成规划、语用注解与正文生成', async (): Promise<void> => {
  let 结果 = await 运行模拟(false)
  assert.equal(结果.记录.状态, 'completed')
  assert.equal(结果.正文, `候车\n\n${正确正文}`)
})

await test('逐段生成流水线按片段顺序生成标题与正文', async (): Promise<void> => {
  let 结果 = await 运行模拟(false, true)
  assert.equal(结果.记录.状态, 'completed')
  assert.equal(结果.正文, `候车\n\n${正确正文}`)
  assert.ok(结果.记录.模型调用列表.some((项) => 项.阶段 === '逐段正文生成 s'))
})

await test('片段规划错误连同定位信息反馈模型，修复后继续完成生成', async (): Promise<void> => {
  let 结果 = await 运行模拟(true)
  assert.equal(结果.记录.状态, 'completed')
  let 规划调用 = 结果.记录.模型调用列表.filter((项) => 项.阶段 === '话语片段规划')
  assert.equal(规划调用.length, 2)
  assert.match(规划调用[0]?.解析错误 ?? '', /片段 s/)
  assert.match(规划调用[0]?.解析错误 ?? '', /missing-reference/)
  let 修复提示 = 规划调用[1]?.输入消息.at(-1)?.content ?? ''
  assert.match(修复提示, /规划违反领域约束/)
  assert.match(修复提示, /片段 s/)
})

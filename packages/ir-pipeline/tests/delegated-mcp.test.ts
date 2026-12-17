import { Client, type CallToolResult } from '@modelcontextprotocol/client'
import { InMemoryTransport } from '@modelcontextprotocol/server'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { 反向委托IR写作MCP服务 } from '../src/delegated-mcp.js'
import { 测试风格参数示例 } from '../test-support/candidate-cases.js'

function 解析文本JSON(结果: CallToolResult): Record<string, unknown> {
  assert.equal(结果.content.length, 1)
  let 块 = 结果.content[0]
  assert.ok(块 !== undefined && 块.type === 'text')
  return JSON.parse(块.text) as Record<string, unknown>
}

await test('反向委托MCP服务支持多步说明书推进、校验打回修复并最终成文', async (): Promise<void> => {
  let 服务 = new 反向委托IR写作MCP服务().创建服务()
  let 客户端 = new Client({ name: 'delegated-test', version: '' })
  let [客户端传输, 服务端传输] = InMemoryTransport.createLinkedPair()
  await Promise.all([服务.connect(服务端传输), 客户端.connect(客户端传输)])

  try {
    let 第一步 = 解析文本JSON(
      await 客户端.callTool({
        name: 'ir_start',
        arguments: { task: '写一篇等待。', kind: 'article', style: structuredClone(测试风格参数示例) },
      }),
    )
    assert.equal(第一步.status, 'awaiting_input')
    assert.equal(第一步.step, '事件内容规划')
    let sessionId = 第一步.sessionId
    assert.equal(typeof sessionId, 'string')

    let 错载荷 = 解析文本JSON(
      await 客户端.callTool({ name: 'ir_submit', arguments: { sessionId, payload: { 非法: true } } }),
    )
    assert.equal(错载荷.status, 'validation_error')
    assert.equal(错载荷.step, '事件内容规划')

    let 内容结果 = 解析文本JSON(
      await 客户端.callTool({
        name: 'ir_submit',
        arguments: {
          sessionId,
          payload: {
            核心话题: '候车',
            实体列表: [{ key: 'me', 概念原型: '我', 实体类别: '人称' }],
            时间范围列表: [{ key: 'now', 说明: '现在' }],
            事件列表: [
              { key: 'wait', 时间范围key: 'now', 核心发生: { 谓词: '等待', 论元: [{ 角色: '施事', 实体key: 'me' }] } },
            ],
            命题列表: [{ key: 'p', 类型: '事件断言', 事件key: 'wait', 算子: [] }],
            事件先后: [],
            范围先后: [],
            范围包含: [],
            内容关系列表: [],
          },
        },
      }),
    )
    assert.equal(内容结果.status, 'awaiting_input')
    assert.equal(内容结果.step, '话语片段规划')

    let 话语结果 = 解析文本JSON(
      await 客户端.callTool({
        name: 'ir_submit',
        arguments: {
          sessionId,
          payload: {
            片段列表: [
              {
                key: 's',
                时间范围key: 'now',
                参照事件key: 'wait',
                视角主体key: 'me',
                进入方式: { 类型: '开篇' },
                目标字数: [5, 30],
                提及列表: [
                  {
                    key: 'm',
                    命题key: 'p',
                    叙述用途: '首次呈现',
                    时体: '进行',
                    呈现阶段: '持续',
                    时间视角: { 类型: '主线' },
                  },
                ],
              },
            ],
            关系列表: [],
          },
        },
      }),
    )
    assert.equal(话语结果.step, '礼貌策略决策')

    let 礼貌结果 = 解析文本JSON(
      await 客户端.callTool({
        name: 'ir_submit',
        arguments: { sessionId, payload: { 提及决策: [{ 提及key: 'm', 面子威胁度: '低', 礼貌策略: '直接无缓冲' }] } },
      }),
    )
    assert.equal(礼貌结果.step, '言语行为决策')

    let 语力结果 = 解析文本JSON(
      await 客户端.callTool({
        name: 'ir_submit',
        arguments: { sessionId, payload: { 提及决策: [{ 提及key: 'm', 言语行为: '断言', 情绪强度: 0.5 }] } },
      }),
    )
    assert.equal(语力结果.step, '评价与级差决策')

    let 评价结果 = 解析文本JSON(
      await 客户端.callTool({
        name: 'ir_submit',
        arguments: {
          sessionId,
          payload: {
            提及决策: [
              {
                提及key: 'm',
                态度类型: '无显性评价',
                介入方式: '独白断言',
                级差力度: '低',
                修饰方式: '零修饰白描',
                目标修饰词: null,
              },
            ],
          },
        },
      }),
    )
    assert.equal(评价结果.step, '信息裁剪决策')

    let 裁剪结果 = 解析文本JSON(
      await 客户端.callTool({
        name: 'ir_submit',
        arguments: {
          sessionId,
          payload: { 提及决策: [{ 提及key: 'm', 保留该提及: true, 省略题元列表: [], 并入目标提及key: null }] },
        },
      }),
    )
    assert.equal(裁剪结果.step, '修辞扩展决策')

    let 扩展结果 = 解析文本JSON(
      await 客户端.callTool({
        name: 'ir_submit',
        arguments: { sessionId, payload: { 提及决策: [{ 提及key: 'm', 核心性: '主干核心', 卫星列表: [] }] } },
      }),
    )
    assert.equal(扩展结果.step, '信息结构决策')

    let 信息结构结果 = 解析文本JSON(
      await 客户端.callTool({
        name: 'ir_submit',
        arguments: {
          sessionId,
          payload: { 提及决策: [{ 提及key: 'm', 焦点类型: '平铺信息焦点', 预设依据: null, 信息包装: '新信息引入' }] },
        },
      }),
    )
    assert.equal(信息结构结果.step, '词汇映射决策')

    let 词汇结果 = 解析文本JSON(
      await 客户端.callTool({
        name: 'ir_submit',
        arguments: { sessionId, payload: { 提及决策: [{ 提及key: 'm', 谓词目标词: null, 实体词替换: [] }] } },
      }),
    )
    assert.equal(词汇结果.step, '韵律封装决策')

    let 韵律结果 = 解析文本JSON(
      await 客户端.callTool({
        name: 'ir_submit',
        arguments: {
          sessionId,
          payload: {
            提及决策: [
              {
                提及key: 'm',
                语调单位数: 1,
                边界调型: '终结调',
                音步策略: '自然均衡音步',
                句首挂件: null,
                句尾助词: null,
                目标字数区间: [8, 18],
                结尾标点: '。',
              },
            ],
          },
        },
      }),
    )
    assert.equal(韵律结果.step, '整篇正文直出')

    let 最终结果 = 解析文本JSON(
      await 客户端.callTool({
        name: 'ir_submit',
        arguments: { sessionId, payload: { 标题: '候车', 片段列表: [{ 片段key: 's', 正文: '我仍在等车。' }] } },
      }),
    )
    assert.equal(最终结果.status, 'completed')
    assert.equal(最终结果.text, '候车\n\n我仍在等车。')
  } finally {
    await Promise.all([客户端.close(), 服务.close()])
  }
})

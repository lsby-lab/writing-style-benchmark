import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { z } from 'zod'
import { IR流水线实现 } from '../src/index.js'
import type { 正文结构 } from '../src/model/ir/body-candidate.js'
import type { 内容传输数据 } from '../src/model/ir/content-schema.js'
import type { 话语计划传输数据 } from '../src/model/ir/discourse-schema.js'
import type { 流水线调试详情 } from '../src/model/runtime/debug-types.js'
import { 测试风格参数示例 } from '../test-support/candidate-cases.js'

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
let 礼貌响应 = { 提及决策: [{ 提及key: 'm', 面子威胁度: '低', 礼貌策略: '直接无缓冲' }] }
let 言语行为响应 = { 提及决策: [{ 提及key: 'm', 言语行为: '断言', 情绪强度: 0.5 }] }
let 评价响应 = {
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
}
let 信息裁剪响应 = { 提及决策: [{ 提及key: 'm', 保留该提及: true, 省略题元列表: [], 并入目标提及key: null }] }
let 词汇映射响应 = { 提及决策: [{ 提及key: 'm', 谓词目标词: null, 实体词替换: [] }] }

let 正确正文 = '我仍在等车。'
let 请求Schema = z.object({ messages: z.array(z.object({ role: z.string(), content: z.string() })) })

function 返回载荷(内容文本: string): string {
  return JSON.stringify({ choices: [{ message: { content: 内容文本 }, finish_reason: 'stop' }] })
}

async function 运行模拟(制造规划错误: boolean): Promise<{ 正文: string | null; 记录: 流水线调试详情 }> {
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
      } else if (提示.includes('Brown & Levinson')) {
        结果 = JSON.stringify(礼貌响应)
      } else if (提示.includes('依据言语行为理论')) {
        结果 = JSON.stringify(言语行为响应)
      } else if (提示.includes('Martin & White')) {
        结果 = JSON.stringify(评价响应)
      } else if (提示.includes('省略题元列表与同片段并入目标')) {
        结果 = JSON.stringify(信息裁剪响应)
      } else if (提示.includes('依据 RST')) {
        结果 = JSON.stringify({ 提及决策: [{ 提及key: 'm', 核心性: '主干核心', 卫星列表: [] }] })
      } else if (提示.includes('新旧信息包装') || 提示.includes('信息包装（新信息引入')) {
        结果 = JSON.stringify({
          提及决策: [{ 提及key: 'm', 焦点类型: '平铺信息焦点', 预设依据: null, 信息包装: '新信息引入' }],
        })
      } else if (提示.includes('Wallace Chafe')) {
        结果 = JSON.stringify({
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
        })
      } else if (提示.includes('谓词目标词')) {
        结果 = JSON.stringify(词汇映射响应)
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
      模型: {
        地址: `http://127.0.0.1:${地址.port}/v1`,
        密钥: 'local',
        模型: 'mock',
        是否支持函数调用: false,
        支持温度: false,
        支持JSON模式: true,
        规划温度: 0.3,
        渲染温度: 0.65,
        规划最多轮次: 3,
        渲染最多轮次: 3,
      },
      风格参数: structuredClone(测试风格参数示例),
      调试回调: (详情: 流水线调试详情): void => {
        调试记录 = 详情
      },
    }
    let 实现 = new IR流水线实现(配置)
    let 正文 = await 实现.生成正文({ 写作任务: '写一篇等待。', 题目: { kind: 'article' } })
    if (调试记录 === undefined) throw new Error('缺少调试记录')
    return { 正文, 记录: 调试记录 }
  } finally {
    服务器.close()
  }
}

await test('整篇直出流水线完成规划、平权理论推进与正文生成', async (): Promise<void> => {
  let 结果 = await 运行模拟(false)
  assert.equal(结果.记录.状态, 'completed')
  assert.equal(结果.正文, `候车\n\n${正确正文}`)
  assert.deepEqual(
    结果.记录.理论轨迹列表.map((项) => 项.理论名称),
    [
      '内容构建理论',
      '语域理论',
      '话语组织理论',
      '礼貌策略理论',
      '言语行为理论',
      '评价与级差理论',
      '信息裁剪理论',
      '修辞扩展理论',
      '信息结构理论',
      '词汇映射理论',
      '韵律封装理论',
    ],
  )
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

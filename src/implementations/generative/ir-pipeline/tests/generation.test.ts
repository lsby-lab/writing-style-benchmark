import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { z } from 'zod'
import { IR流水线实现 } from '../index.js'
import type { 候选核对 } from '../model/planning/audit-schema.js'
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
let 正确正文 = '我仍在等车。我还在安静地等着同一趟车。'
let 错误正文 = '我仍在等车。车已经进站了。'
let 请求Schema = z.object({ messages: z.array(z.object({ role: z.string(), content: z.string() })) })
let 审计输入Schema = z.array(
  z.object({
    序号: z.number(),
    版本: z.number(),
    标题: z.string(),
    片段列表: z.array(z.object({ 片段key: z.string(), 正文: z.string() })),
  }),
)

function 构造正文(正文: string, 双片段: boolean): 正文结构 {
  return {
    标题: '标题很长也不计入正文',
    片段列表: [{ 片段key: 's', 正文 }, ...(双片段 ? [{ 片段key: 's2', 正文: 正确正文 }] : [])],
  }
}

function 构造核对(序号: number, 版本: number, 正文: string, 片段key: string): 候选核对 {
  let 等待 = '我仍在等车。'
  let 有新增 = 正文 === 错误正文
  let 断言: 候选核对['片段核对'][number]['断言'] = [
    {
      证据: { 起始: 0, 结束: 有新增 ? 等待.length : 正文.length, 原文: 有新增 ? 等待 : 正文 },
      提及key: 片段key === 's' ? 'm' : 'm2',
      类型: '叙事事实',
      谓词: '等待',
      论元: [{ 角色: '施事', 实体key: 'me' }],
      时间范围key: 'now',
      算子: [],
      时体: '进行',
      呈现阶段: '持续',
      结论: '一致',
      说明: '保持原候车事实',
    },
  ]
  if (有新增)
    断言.push({
      证据: { 起始: 等待.length, 结束: 正文.length, 原文: 正文.slice(等待.length) },
      提及key: null,
      类型: '叙事事实',
      谓词: '进站',
      论元: [],
      时间范围key: 'now',
      算子: [],
      时体: '已然',
      呈现阶段: '完成',
      结论: '新增事实',
      说明: '原内容没有列车已进站事件',
    })
  return { 序号, 版本, 片段核对: [{ 片段key, 断言 }] }
}

async function 运行模拟(
  全部违规: boolean,
  复审协议错误 = false,
  首次规划错误 = false,
  核对截断 = false,
  双片段 = false,
): Promise<{ 正文: string | null; 错误: string | null; 记录: 流水线调试详情; 修复次数: number }> {
  let 生成次数 = 0
  let 修复次数 = 0
  let 规划次数 = 0
  let 服务错误: string[] = []
  let 记录: 流水线调试详情 | undefined
  let 服务 = createServer((请求, 响应): void => {
    let 数据 = ''
    请求.setEncoding('utf8')
    请求.on('data', (片段: string): void => {
      数据 += 片段
    })
    请求.on('end', (): void => {
      try {
        let body = 请求Schema.parse(JSON.parse(数据))
        let 系统 = body.messages[0]?.content
        let 用户 = body.messages[1]?.content
        assert.ok(系统 !== undefined && 用户 !== undefined)
        let 输出: 内容传输数据 | 话语计划传输数据 | 语用决策数据 | 正文结构 | { 候选核对: 候选核对[] }
        let 结束原因 = 'stop'
        if (系统.includes('形式语义规划器')) 输出 = 内容
        else if (系统.includes('安排讲述顺序')) {
          输出 = structuredClone(话语)
          if (双片段) {
            let 首段 = 输出.片段列表[0]
            let 提及 = 首段?.提及列表[0]
            assert.ok(首段 !== undefined && 提及 !== undefined)
            输出.片段列表.push({
              ...首段,
              key: 's2',
              进入方式: { 类型: '承接' },
              提及列表: [{ ...提及, key: 'm2', 叙述用途: '复提' }],
            })
          }
          if (首次规划错误 && 规划次数 === 0) {
            let 片段 = 输出.片段列表[0]
            assert.ok(片段 !== undefined)
            片段.参照事件key = 'missing-reference'
          }
          规划次数++
        } else if (系统.includes('语用学')) {
          输出 = structuredClone(语用)
          let 决策 = 输出.提及决策[0]
          assert.ok(决策 !== undefined)
          if (双片段) 输出.提及决策.push({ ...决策, 提及key: 'm2' })
        } else if (系统.includes('受限表层写作者')) {
          输出 = 构造正文(全部违规 || 生成次数 === 0 ? 错误正文 : 正确正文, 双片段)
          生成次数++
        } else if (系统.includes('只修订当前正文')) {
          修复次数++
          输出 = 构造正文(错误正文, 双片段)
        } else {
          assert.ok(系统.includes('独立核对'))
          let 行 = 用户.split('\n').find((文本) => 文本.startsWith('正文候选：'))
          assert.ok(行 !== undefined)
          let 候选 = 审计输入Schema.parse(JSON.parse(行.slice('正文候选：'.length)))
          assert.equal(候选.length, 1)
          输出 = {
            候选核对: 候选.map((项): 候选核对 => {
              let 段 = 项.片段列表[0]
              assert.ok(段 !== undefined)
              assert.equal(项.片段列表.length, 1)
              if (核对截断 && 项.序号 === 1 && 项.版本 === 1) 结束原因 = 'length'
              return 构造核对(项.序号, 复审协议错误 && 项.版本 > 1 ? 项.版本 - 1 : 项.版本, 段.正文, 段.片段key)
            }),
          }
        }
        响应.setHeader('Content-Type', 'application/json')
        响应.end(
          JSON.stringify({
            model: 'local-model',
            choices: [{ message: { content: JSON.stringify(输出) }, finish_reason: 结束原因 }],
          }),
        )
      } catch (错误) {
        服务错误.push(错误 instanceof Error ? 错误.message : String(错误))
        响应.statusCode = 400
        响应.end(JSON.stringify({ error: '本地模拟协议不匹配' }))
      }
    })
  })
  await new Promise<void>((完成) => 服务.listen(0, '127.0.0.1', 完成))
  let 正文: string | null = null
  let 错误: string | null = null
  try {
    let 地址 = 服务.address()
    assert.ok(地址 !== null && typeof 地址 !== 'string')
    let 实现 = new IR流水线实现({
      候选数量: 2,
      模型: { 地址: `http://127.0.0.1:${地址.port}/v1`, 密钥: 'local-test', 模型: 'local-model' },
      调试回调: (结果): void => {
        记录 = 结果
      },
    })
    try {
      正文 = await 实现.生成正文({
        写作任务: '写一篇等待短文，标题独占一行，正文 5～30 字。',
        题目: { id: 'local', title: '等待', kind: 'article', input: '写一篇等待短文。', min: 5, max: 双片段 ? 80 : 30 },
      })
    } catch (异常) {
      错误 = 异常 instanceof Error ? 异常.message : String(异常)
    }
    assert.deepEqual(服务错误, [])
    assert.ok(记录 !== undefined)
    return { 正文, 错误, 记录, 修复次数 }
  } finally {
    await new Promise<void>((完成, 拒绝) =>
      服务.close((异常) => {
        if (异常 !== undefined) 拒绝(异常)
        else 完成()
      }),
    )
  }
}

await test('生成流程独立核对后选择忠实正文，修订保留旧版本且重新核对', async (): Promise<void> => {
  let 结果 = await 运行模拟(false)
  assert.equal(结果.错误, null)
  assert.equal(结果.正文, `标题很长也不计入正文\n\n${正确正文}`)
  assert.equal(结果.修复次数, 1)
  assert.equal(结果.记录.状态, 'completed')
  assert.equal(结果.记录.模型调用列表.filter((项) => 项.阶段.startsWith('Phase 4：独立正文核对')).length, 3)
  let 违规 = 结果.记录.候选评估列表.find((项) => 项.核对状态 === '违规')
  assert.ok(违规 !== undefined)
  assert.equal(违规.版本, 2)
  assert.equal(违规.历史[0]?.核对状态, '违规')
  assert.ok(结果.记录.候选评估列表.some((项) => 项.合格))
})

await test('有限修复后全部违规时明确失败，不交付最高形式分正文', async (): Promise<void> => {
  let 结果 = await 运行模拟(true)
  assert.equal(结果.正文, null)
  assert.match(结果.错误 ?? '', /没有忠实且篇幅合格/)
  assert.equal(结果.修复次数, 2)
  assert.equal(结果.记录.状态, 'failed')
  assert.ok(结果.记录.候选评估列表.every((项) => 项.合格 === false && 项.版本 === 2 && 项.历史.length === 1))
})

await test('修订复审协议失败保留诊断，仍可交付初次核对已合格候选', async (): Promise<void> => {
  let 结果 = await 运行模拟(false, true)
  assert.equal(结果.错误, null)
  assert.equal(结果.正文, `标题很长也不计入正文\n\n${正确正文}`)
  assert.equal(结果.记录.模型调用列表.filter((项) => 项.阶段.startsWith('Phase 4：独立正文核对')).length, 4)
  let 修订项 = 结果.记录.候选评估列表.find((项) => 项.版本 === 2)
  assert.ok(修订项 !== undefined)
  assert.equal(修订项.核对状态, '未确定')
  assert.equal(修订项.合格, false)
  assert.equal(修订项.历史[0]?.核对状态, '违规')
  assert.ok(结果.记录.候选生成错误.some((项) => 项.阶段 === '修订后核对' && 项.错误.includes('版本不符')))
})

await test('核对截断即使JSON完整也不能应用，不重复原请求，仍选择其他完整合格候选', async (): Promise<void> => {
  let 结果 = await 运行模拟(false, false, false, true)
  assert.equal(结果.错误, null)
  let 调用 = 结果.记录.模型调用列表.filter((项) => 项.阶段.startsWith('Phase 4：独立正文核对 候选 1 版本 1'))
  assert.equal(调用.length, 1)
  let 首次 = 调用[0]
  assert.ok(首次 !== undefined)
  assert.equal(首次.结束原因, 'length')
  assert.match(首次.解析错误 ?? '', /截断/)
  let 候选 = 结果.记录.候选评估列表.find((项) => 项.序号 === 1)
  let 历史 = 候选?.历史[0]
  assert.ok(历史 !== undefined)
  assert.equal(历史.核对状态, '未确定')
  assert.equal(历史.核对, null)
  assert.equal(结果.记录.最佳候选序号, 2)
})

await test('多候选多片段逐次核对，完整聚合后才能选择正文', async (): Promise<void> => {
  let 结果 = await 运行模拟(false, false, false, false, true)
  assert.equal(结果.错误, null)
  assert.equal(结果.正文, `标题很长也不计入正文\n\n${正确正文}\n\n${正确正文}`)
  let 调用 = 结果.记录.模型调用列表.filter((项) => 项.阶段.startsWith('Phase 4：独立正文核对'))
  assert.equal(调用.length, 6)
  let 最佳 = 结果.记录.候选评估列表.find((项) => 项.合格)
  assert.deepEqual(
    最佳?.核对.核对?.片段核对.map((项) => 项.片段key),
    ['s', 's2'],
  )
})

await test('片段规划错误连同定位信息反馈模型，修复后继续完成生成', async (): Promise<void> => {
  let 结果 = await 运行模拟(false, false, true)
  assert.equal(结果.错误, null)
  let 规划调用 = 结果.记录.模型调用列表.filter((项) => 项.阶段 === 'Phase 1b：话语片段规划')
  assert.equal(规划调用.length, 2)
  assert.match(规划调用[0]?.解析错误 ?? '', /片段 s/)
  assert.match(规划调用[0]?.解析错误 ?? '', /missing-reference/)
  let 修复提示 = 规划调用[1]?.输入消息.at(-1)?.content ?? ''
  assert.match(修复提示, /规划违反领域约束/)
  assert.match(修复提示, /片段 s/)
  assert.equal(结果.记录.状态, 'completed')
})

import { 正文候选 } from '../model/domain/body-candidate.js'
import { 话语计划 } from '../model/domain/discourse-plan.js'
import { 形式化IR } from '../model/domain/ir.js'
import type { 候选核对 } from '../model/planning/audit-schema.js'
import { 构造候选示例 } from './candidate-cases.js'

export function 构造分段核对示例(): { 候选: 正文候选; ir: 形式化IR; 首段: 候选核对; 次段: 候选核对 } {
  let 示例 = 构造候选示例()
  let 数据 = 示例.ir.获得话语().导出快照()
  let 原片段 = 数据.片段列表[0]
  let 原提及 = 原片段?.提及列表[0]
  if (原片段 === undefined || 原提及 === undefined) throw new Error('候选示例缺少片段')
  数据.片段列表.push({
    ...原片段,
    key: 's2',
    进入方式: { 类型: '承接' },
    提及列表: [{ ...原提及, key: 'm2', 叙述用途: '复提' }],
  })
  let 话语 = new 话语计划(示例.ir.获得内容(), 数据)
  let ir = new 形式化IR({ 内容: 示例.ir.获得内容(), 话语, 语境: 示例.ir.获得语境() })
  let 候选 = new 正文候选({
    序号: 1,
    话语,
    题目类型: 'article',
    结构: {
      标题: '等待',
      片段列表: [
        { 片段key: 's', 正文: '我等车。' },
        { 片段key: 's2', 正文: '我等车。' },
      ],
    },
  })
  let 次段 = structuredClone(示例.核对)
  let 项 = 次段.片段核对[0]
  let 断言 = 项?.断言[0]
  if (项 === undefined || 断言 === undefined) throw new Error('候选示例缺少核对')
  项.片段key = 's2'
  断言.提及key = 'm2'
  return { 候选, ir, 首段: 示例.核对, 次段 }
}

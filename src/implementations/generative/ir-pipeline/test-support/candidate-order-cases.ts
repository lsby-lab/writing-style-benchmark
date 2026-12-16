import { 正文候选 } from '../model/domain/body-candidate.js'
import { 内容模型 } from '../model/domain/content-model.js'
import { 话语计划 } from '../model/domain/discourse-plan.js'
import { 形式化IR } from '../model/domain/ir.js'
import type { 候选核对 } from '../model/planning/audit-schema.js'
import type { 话语计划传输数据 } from '../model/planning/discourse-schema.js'
import { 构造候选示例 } from './candidate-cases.js'

export function 构造倒序示例(局部回望: boolean): { ir: 形式化IR; 候选: 正文候选; 核对: 候选核对 } {
  let 基础 = 构造候选示例()
  let 数据 = 基础.ir.获得内容().导出快照()
  数据.事件列表.push({
    key: 'leave',
    核心发生: { 谓词: '离开', 论元: [{ 角色: '施事', 实体key: 'me' }] },
    时间范围key: 'now',
  })
  数据.命题列表.push({ key: 'p2', 类型: '事件断言', 事件key: 'leave', 算子: [] })
  数据.事件先后.push({ 先key: 'wait', 后key: 'leave' })
  let 内容 = new 内容模型(数据)
  let 提及1 = {
    key: 'm',
    命题key: 'p',
    叙述用途: '首次呈现',
    时体: '已然',
    呈现阶段: '持续',
    时间视角: 局部回望 ? { 类型: '局部回望', 时间范围key: 'now', 参照事件key: 'wait' } : { 类型: '主线' },
  } satisfies 话语计划传输数据['片段列表'][number]['提及列表'][number]
  let 提及2 = {
    key: 'm2',
    命题key: 'p2',
    叙述用途: '首次呈现',
    时体: '已然',
    呈现阶段: '持续',
    时间视角: { 类型: '主线' },
  } satisfies typeof 提及1
  let 话语 = new 话语计划(内容, {
    片段列表: [
      {
        key: 's',
        时间范围key: 'now',
        参照事件key: 'leave',
        视角主体key: 'me',
        进入方式: { 类型: '开篇' },
        目标字数: [1, 50],
        提及列表: 局部回望 ? [提及2, 提及1] : [提及1, 提及2],
      },
    ],
    关系列表: [],
  })
  let ir = new 形式化IR({ 内容, 话语, 语境: 基础.ir.获得语境() })
  let 候选 = new 正文候选({
    序号: 1,
    结构: { 标题: '等待', 片段列表: [{ 片段key: 's', 正文: '我离开。我等车。' }] },
    话语,
    题目类型: 'article',
  })
  let 断言 = 基础.核对.片段核对[0]?.断言[0]
  if (断言 === undefined) throw new Error('缺少示例断言')
  let 核对: 候选核对 = {
    序号: 1,
    版本: 1,
    片段核对: [
      {
        片段key: 's',
        断言: [
          { ...断言, 提及key: 'm2', 谓词: '离开', 时体: '已然', 证据: { 起始: 0, 结束: 4, 原文: '我离开。' } },
          { ...断言, 时体: '已然', 证据: { 起始: 4, 结束: 8, 原文: '我等车。' } },
        ],
      },
    ],
  }
  return { ir, 候选, 核对 }
}

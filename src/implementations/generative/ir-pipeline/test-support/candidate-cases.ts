import { 正文候选 } from '../model/domain/body-candidate.js'
import { 内容模型 } from '../model/domain/content-model.js'
import { 话语计划 } from '../model/domain/discourse-plan.js'
import { 形式化IR } from '../model/domain/ir.js'
import type { 候选核对 } from '../model/planning/audit-schema.js'

export function 构造候选示例(序号 = 1, 正文 = '我等车。'): { ir: 形式化IR; 候选: 正文候选; 核对: 候选核对 } {
  let 内容 = new 内容模型({
    核心话题: '等待',
    实体列表: [{ key: 'me', 概念原型: '我', 实体类别: '人称' }],
    时间范围列表: [{ key: 'now', 说明: '现在' }],
    事件列表: [
      { key: 'wait', 核心发生: { 谓词: '等待', 论元: [{ 角色: '施事', 实体key: 'me' }] }, 时间范围key: 'now' },
    ],
    命题列表: [{ key: 'p', 类型: '事件断言', 事件key: 'wait', 算子: [] }],
    事件先后: [],
    范围先后: [],
    范围包含: [],
    内容关系列表: [],
  })
  let 话语 = new 话语计划(内容, {
    片段列表: [
      {
        key: 's',
        时间范围key: 'now',
        参照事件key: 'wait',
        视角主体key: 'me',
        进入方式: { 类型: '开篇' },
        目标字数: [1, 50],
        提及列表: [
          { key: 'm', 命题key: 'p', 叙述用途: '首次呈现', 时体: '进行', 呈现阶段: '持续', 时间视角: { 类型: '主线' } },
        ],
      },
    ],
    关系列表: [],
  })
  let ir = new 形式化IR({
    内容,
    话语,
    语境: {
      语场话题: '等待',
      语式媒介: '独白',
      说话人: 内容.获得实体('me'),
      听话人: 内容.获得实体('me'),
      权力差: 0,
      社交距离: 0,
    },
  })
  let 候选 = new 正文候选({
    序号,
    结构: { 标题: '很长很长的标题', 片段列表: [{ 片段key: 's', 正文 }] },
    话语,
    题目类型: 'article',
  })
  let 核对: 候选核对 = {
    序号,
    版本: 1,
    片段核对: [
      {
        片段key: 's',
        断言: [
          {
            证据: { 起始: 0, 结束: 正文.length, 原文: 正文 },
            提及key: 'm',
            类型: '叙事事实',
            谓词: '等待',
            论元: [{ 角色: '施事', 实体key: 'me' }],
            时间范围key: 'now',
            算子: [],
            时体: '进行',
            呈现阶段: '持续',
            结论: '一致',
            说明: '保持等待',
          },
        ],
      },
    ],
  }
  return { ir, 候选, 核对 }
}

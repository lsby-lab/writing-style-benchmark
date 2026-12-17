import { 正文候选 } from '../src/model/ir/body-candidate.js'
import { 内容模型 } from '../src/model/ir/content-model.js'
import { 话语计划 } from '../src/model/ir/discourse-plan.js'
import type { 完整IR } from '../src/model/ir/ir.js'
import { 评价与级差理论 } from '../src/model/theories/appraisal-theory.js'
import { 信息裁剪理论 } from '../src/model/theories/information-trimming-theory.js'
import { 词汇映射理论 } from '../src/model/theories/lexical-mapping-theory.js'
import { 礼貌策略理论 } from '../src/model/theories/politeness-theory.js'
import { 韵律封装理论 } from '../src/model/theories/prosody-theory.js'
import { 言语行为理论 } from '../src/model/theories/speech-act-theory.js'

export function 构造完整IR示例(正文 = '我等车。'): { ir: 完整IR; 候选: 正文候选 } {
  let 内容 = new 内容模型({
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
  let 提及 = 话语.获得提及('m')
  let 礼貌策略 = 礼貌策略理论.从决策构造表(话语, [{ 提及, 面子威胁度: '低', 策略: '直接无缓冲' }])
  let 言语行为 = 言语行为理论.从决策构造表(话语, [{ 提及, 言语行为: '断言', 情绪强度: 0.5 }])
  let 评价策略 = 评价与级差理论.从决策构造表(话语, [
    { 提及, 态度类型: '无显性评价', 介入方式: '独白断言', 级差力度: '低', 修饰方式: '零修饰白描', 目标修饰词: null },
  ])
  let 信息裁剪 = 信息裁剪理论.从决策构造表(内容, 话语, [
    { 提及, 保留该提及: true, 省略题元列表: [], 并入目标提及key: null },
  ])
  let 词汇映射 = 词汇映射理论.从决策构造表(内容, 话语, [{ 提及, 谓词目标词: null, 实体词替换: [] }])
  let { 韵律封装 } = new 韵律封装理论({ 典型句长区间: [6, 16], 偏好结尾标点: '。' }).应用({
    话语,
    言语行为,
    评价策略,
    词汇映射,
  })

  let ir: 完整IR = {
    原始任务: '候车',
    提示任务: '候车',
    题目类型: 'article',
    语境: {
      语场话题: '候车',
      语式媒介: '独白',
      说话人: 内容.获得实体('me'),
      听话人: 内容.获得实体('me'),
      权力差: 0,
      社交距离: 0.5,
    },
    内容,
    话语,
    礼貌策略,
    言语行为,
    评价策略,
    信息裁剪,
    修辞扩展: new Map([[提及, { 核心性: '主干核心', 卫星列表: [] }]]),
    信息结构: new Map([[提及, { 焦点类型: '平铺信息焦点', 预设依据: null, 信息包装: '新信息引入' }]]),
    词汇映射,
    韵律封装,
  }
  let 候选 = new 正文候选({ 结构: { 标题: '候车', 片段列表: [{ 片段key: 's', 正文 }] }, 话语, 题目类型: 'article' })
  return { ir, 候选 }
}

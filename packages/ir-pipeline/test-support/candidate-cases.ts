import { 正文候选 } from '../src/model/ir/body-candidate.js'
import { 内容模型 } from '../src/model/ir/content-model.js'
import type { 写作IR } from '../src/model/ir/ir.js'
import { 讲述计划 } from '../src/model/ir/narration-plan.js'
import { 发声者表 } from '../src/model/ir/speaker.js'
import type { 可渲染IR } from '../src/model/render/render-manifest.js'
import { 评价与级差理论 } from '../src/model/theories/appraisal-theory.js'
import { 信息裁剪理论 } from '../src/model/theories/information-trimming-theory.js'
import { 词汇映射理论 } from '../src/model/theories/lexical-mapping-theory.js'
import { 礼貌策略理论 } from '../src/model/theories/politeness-theory.js'
import { 韵律封装理论, type 韵律封装理论参数 } from '../src/model/theories/prosody-theory.js'
import { 言语行为理论 } from '../src/model/theories/speech-act-theory.js'

export let 测试韵律参数示例: 韵律封装理论参数 = {
  句长倾向: '短句为主',
  停顿节奏倾向: '短促句号利落',
  音步偏好: '随语域自动',
  典型句长区间: [8, 18],
  语气助词补偿: '按需偶用',
}

export let 测试发声者 = new 发声者表([
  {
    key: 'narrator',
    名称: '我',
    类别: '叙述者',
    描述: '故事之外的观察者',
    说话方式: '冷静克制、像一个清醒的观察者在记笔记',
  },
])

export function 构造完整IR示例(正文 = '我等车。'): { ir: 可渲染IR & Required<写作IR>; 候选: 正文候选 } {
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
  let 讲述 = new 讲述计划(内容, 测试发声者, {
    场景列表: [{ key: 'scene', 说明: '车站' }],
    节拍列表: [
      {
        key: 's',
        场景key: 'scene',
        叙事功能: '进展',
        时间范围key: 'now',
        参照事件key: 'wait',
        视角主体key: 'me',
        进入方式: { 类型: '开篇' },
        目标字数: [1, 50],
        话语单元列表: [
          {
            key: 'u',
            发声者key: 'narrator',
            听话人key: null,
            附带言语: null,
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
      },
    ],
    节拍关系列表: [],
  })
  let 提及 = 讲述.获得提及('m')
  let 目标 = [提及]
  let 礼貌策略 = 礼貌策略理论.从决策构造表(目标, [{ 提及, 面子威胁度: '低', 策略: '直接无缓冲' }])
  let 言语行为 = 言语行为理论.从决策构造表(目标, [{ 提及, 言语行为: '断言', 情绪强度: 0.5 }])
  let 评价策略 = 评价与级差理论.从决策构造表(目标, [
    { 提及, 态度类型: '无显性评价', 介入方式: '独白断言', 级差力度: '低', 修饰方式: '零修饰白描', 目标修饰词: null },
  ])
  let 信息裁剪 = 信息裁剪理论.从决策构造表(内容, 讲述, 目标, [
    { 提及, 保留该提及: true, 省略题元列表: [], 并入目标提及key: null },
  ])
  let 词汇映射 = 词汇映射理论.从决策构造表(内容, 目标, [{ 提及, 谓词目标词: null, 实体词替换: [] }])
  let 韵律封装 = 韵律封装理论.从决策构造表(目标, 测试韵律参数示例, [
    {
      提及,
      语调单位数: 1,
      边界调型: '终结调',
      音步策略: '自然均衡音步',
      句尾助词: null,
      目标字数区间: [6, 16],
      结尾标点: '。',
    },
  ])

  let ir = {
    任务摘要: '候车',
    发声者: 测试发声者,
    内容,
    讲述,
    语域: new Map([['narrator→读者', { 语场话题: '候车', 权力差: 0, 社交距离: 0.5, 语式媒介: '独白' as const }]]),
    话轮: new Map(),
    言语呈现: new Map(),
    礼貌策略,
    言语行为,
    评价策略,
    信息裁剪,
    修辞扩展: new Map([[提及, { 核心性: '主干核心' as const, 卫星列表: [] }]]),
    信息结构: new Map([[提及, { 焦点类型: '平铺信息焦点' as const, 预设依据: null, 信息包装: '新信息引入' as const }]]),
    词汇映射,
    韵律封装,
  }
  let 候选 = new 正文候选({
    结构: { 标题: '候车', 片段列表: [{ 片段key: 's', 正文 }] },
    话语: 讲述.获得话语(),
    输出标题: true,
    段落分隔符: '\n\n',
  })
  return { ir, 候选 }
}

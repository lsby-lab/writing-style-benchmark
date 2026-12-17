import { z } from 'zod'
import { 评价与级差理论 } from '../theories/appraisal-theory.js'
import { 内容构建理论 } from '../theories/content-theory.js'
import { 话语组织理论 } from '../theories/discourse-theory.js'
import { 信息结构理论 } from '../theories/information-structure-theory.js'
import { 信息裁剪理论 } from '../theories/information-trimming-theory.js'
import { 词汇映射理论 } from '../theories/lexical-mapping-theory.js'
import { 礼貌策略理论 } from '../theories/politeness-theory.js'
import { 韵律封装理论 } from '../theories/prosody-theory.js'
import { 语域理论 } from '../theories/register-theory.js'
import { 修辞扩展理论 } from '../theories/rhetorical-expansion-theory.js'
import { 言语行为理论 } from '../theories/speech-act-theory.js'

export let 理论标识Schema = z.enum([
  '内容',
  '语域',
  '话语',
  '礼貌',
  '行为',
  '评价',
  '裁剪',
  '扩展',
  '结构',
  '词汇',
  '韵律',
])

export type 理论标识 = z.infer<typeof 理论标识Schema>

export type 理论目录条目 = Readonly<{
  标识: 理论标识
  名称: string
  载荷槽位索引: number | null
  是否纯确定性: boolean
  职责: string
  前置依赖: readonly string[]
  参数Schema: unknown
}>

export type 理论目录快照 = Readonly<{
  理论列表: readonly 理论目录条目[]
  渲染器: Readonly<{ 步骤名称: string; 载荷槽位索引: number; 职责: string; 前置依赖: readonly string[] }>
}>

let 内部理论目录: readonly 理论目录条目[] = [
  {
    标识: '内容',
    名称: '内容构建理论',
    载荷槽位索引: 0,
    是否纯确定性: false,
    职责: '抽取核心话题、话语实体、时间范围、事件与命题，构建结构化语义内容模型。',
    前置依赖: ['写作任务', '题目类型'],
    参数Schema: z.toJSONSchema(内容构建理论.参数Schema),
  },
  {
    标识: '语域',
    名称: '语域理论',
    载荷槽位索引: null,
    是否纯确定性: true,
    职责: '依据交际语场、权力差、社交距离与语式媒介生成全局交际语域注解（纯确定性计算）。',
    前置依赖: ['内容'],
    参数Schema: z.toJSONSchema(语域理论.参数Schema),
  },
  {
    标识: '话语',
    名称: '话语组织理论',
    载荷槽位索引: 1,
    是否纯确定性: false,
    职责: '将无序命题编排为分段分句、按时间与叙事视角展开的话语计划（命题提及序列）。',
    前置依赖: ['内容', '语域'],
    参数Schema: z.toJSONSchema(话语组织理论.参数Schema),
  },
  {
    标识: '礼貌',
    名称: '礼貌策略理论',
    载荷槽位索引: 2,
    是否纯确定性: false,
    职责: '评估每条提及的面子威胁度，并选择直接、正礼貌拉近、负礼貌退让或隐晦暗示策略。',
    前置依赖: ['语域', '话语'],
    参数Schema: z.toJSONSchema(礼貌策略理论.参数Schema),
  },
  {
    标识: '行为',
    名称: '言语行为理论',
    载荷槽位索引: 3,
    是否纯确定性: false,
    职责: '为每条提及赋予语力类型（断言、质问、祈使、感叹、反讽）及情绪强度参数。',
    前置依赖: ['语域', '话语', '礼貌策略'],
    参数Schema: z.toJSONSchema(言语行为理论.参数Schema),
  },
  {
    标识: '评价',
    名称: '评价与级差理论',
    载荷槽位索引: 4,
    是否纯确定性: false,
    职责: '决定态度类型、介入方式（独白/留白/改口）、级差力度及修饰克制方式。',
    前置依赖: ['语域', '话语', '言语行为'],
    参数Schema: z.toJSONSchema(评价与级差理论.参数Schema),
  },
  {
    标识: '裁剪',
    名称: '信息裁剪理论',
    载荷槽位索引: 5,
    是否纯确定性: false,
    职责: '判定提及是否省略、省略哪些题元角色或并入邻近提及，控制信息密度与句法紧凑度。',
    前置依赖: ['语域', '话语', '言语行为'],
    参数Schema: z.toJSONSchema(信息裁剪理论.参数Schema),
  },
  {
    标识: '扩展',
    名称: '修辞扩展理论',
    载荷槽位索引: 6,
    是否纯确定性: false,
    职责: '判定提及的核心性，并按需要挂载详述、心理推演、背景、环境或让步等修辞卫星。',
    前置依赖: ['语域', '话语', '言语行为', '评价策略', '信息裁剪'],
    参数Schema: z.toJSONSchema(修辞扩展理论.参数Schema),
  },
  {
    标识: '结构',
    名称: '信息结构理论',
    载荷槽位索引: 7,
    是否纯确定性: false,
    职责: '划分信息焦点类型（平铺/对比纠偏）、预设依据与新旧信息包装顺序。',
    前置依赖: ['语域', '话语', '信息裁剪', '修辞扩展'],
    参数Schema: z.toJSONSchema(信息结构理论.参数Schema),
  },
  {
    标识: '词汇',
    名称: '词汇映射理论',
    载荷槽位索引: 8,
    是否纯确定性: false,
    职责: '为事件谓词与话语实体选择贴合人物语域与虚词密度的表层目标词。',
    前置依赖: ['语域', '话语', '言语行为', '评价策略', '信息裁剪'],
    参数Schema: z.toJSONSchema(词汇映射理论.参数Schema),
  },
  {
    标识: '韵律',
    名称: '韵律封装理论',
    载荷槽位索引: 9,
    是否纯确定性: false,
    职责: '基于语调单位与汉语音步策略，决策句长区间、边界调型、句尾助词与结尾标点。',
    前置依赖: ['语域', '话语', '言语行为', '评价策略', '信息裁剪', '修辞扩展', '信息结构', '词汇映射'],
    参数Schema: z.toJSONSchema(韵律封装理论.参数Schema),
  },
]

/** 查询流水线全部可用语言学理论及最终渲染器的元数据目录。 */
export function 查询理论目录(): 理论目录快照 {
  return {
    理论列表: 内部理论目录,
    渲染器: {
      步骤名称: '整篇正文直出',
      载荷槽位索引: 10,
      职责: '编译完整 IR 渲染清单并结合成文排版与风格例句，一次性生成自然语言正文。',
      前置依赖: ['内容', '语域', '话语', '礼貌', '行为', '评价', '裁剪', '扩展', '结构', '词汇', '韵律'],
    },
  }
}

/** 按理论标识查找对应目录条目，未找到时立即报错。 */
export function 查找理论条目(标识: 理论标识): 理论目录条目 {
  let 命中 = 内部理论目录.find((项) => 项.标识 === 标识)
  if (命中 === undefined) {
    throw new Error(`未知理论标识：${标识}`)
  }
  return 命中
}

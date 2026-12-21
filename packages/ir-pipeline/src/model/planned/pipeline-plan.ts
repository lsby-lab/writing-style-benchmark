import { z } from 'zod'
import { 构造任务模式规划约束, 获得任务模式标签, type 题目类型 } from '../ir/ir-planner.js'
import { 规划错误 } from '../ir/plan-errors.js'
import { 提取有效理论约束, type 人设参数配置, type 理论参数集配置 } from '../runtime/config.js'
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
import type { 模型调用器 } from '../theories/type/theory-types.js'
import { 讲述方式Schema } from './delivery-style.js'
import { 统计例句句长参数 } from './sentence-length.js'

/** 一次写作的完整流水线计划：启用哪些理论，以及每个启用理论的全部参数。 */
export let 流水线计划Schema = z
  .object({
    理由: z.string().trim().min(1).describe('两三句话说明想要什么样的说法，以及为什么这样选'),
    听话人: z.string().trim().min(1).describe('这次的话是说给谁听或写给谁看的，根据任务判断'),
    讲述: 讲述方式Schema.describe('开场、对读者的态度、个人经历与收尾；不适合当前任务的项填 null'),
    内容: 内容构建理论.参数Schema,
    话语: 话语组织理论.参数Schema,
    韵律: 韵律封装理论.参数Schema,
    语域: 语域理论.参数Schema.nullable(),
    礼貌: 礼貌策略理论.参数Schema.nullable(),
    行为: 言语行为理论.参数Schema.nullable(),
    评价: 评价与级差理论.参数Schema.nullable(),
    裁剪: 信息裁剪理论.参数Schema.nullable(),
    扩展: 修辞扩展理论.参数Schema.nullable(),
    结构: 信息结构理论.参数Schema.nullable(),
    词汇: 词汇映射理论.参数Schema.nullable(),
  })
  .strict()

export type 流水线计划 = z.infer<typeof 流水线计划Schema>

let 可选理论用途 = [
  '语域（说话人与听话人的关系、距离和媒介）',
  '礼貌（哪里直说、哪里缓和）',
  '行为（陈述、反问、感叹、祈使或反讽）',
  '评价（态度的种类与强弱、修饰方式）',
  '裁剪（省略与合并重复信息）',
  '扩展（在哪里展开细节、背景或让步）',
  '结构（新旧信息的安排与对比焦点）',
  '词汇（用词的口语程度与虚词多少）',
]

/** 用户指定的参数由代码覆盖到计划上，模型只能补全其余部分。 */
export function 套用指定参数(计划: 流水线计划, 理论: 理论参数集配置): 流水线计划 {
  let 指定 = 提取有效理论约束(理论)
  let 原计划: Record<string, unknown> = { ...计划 }
  let 未启用 = Object.keys(指定).filter((名称) => 原计划[名称] === null)
  if (未启用.length > 0) {
    throw new 规划错误(
      未启用.map((名称) => ({ 位置: 名称, 原因: '用户已指定该理论的参数，必须启用并补全其余字段，不能填 null' })),
    )
  }
  for (let [名称, 参数块] of Object.entries(指定)) {
    原计划[名称] = { ...(原计划[名称] as Record<string, unknown>), ...参数块 }
  }
  return 流水线计划Schema.parse(原计划)
}

/** 句长以例句实测为准，不采用模型的估计；用户指定过句长时尊重用户。 */
function 套用例句句长(计划: 流水线计划, 理论: 理论参数集配置, 参考例句: readonly string[]): 流水线计划 {
  let 韵律 = 理论.韵律
  if (韵律 !== null && (韵律.句长倾向 !== null || 韵律.典型句长区间 !== null)) return 计划
  let 实测 = 统计例句句长参数(参考例句)
  return 实测 === null ? 计划 : { ...计划, 韵律: { ...计划.韵律, ...实测 } }
}

/** 对话模式只写说出口的话，扩展卫星会补出场景与动作；用户没有指定扩展参数时关闭扩展。 */
function 套用任务模式限制(计划: 流水线计划, 理论: 理论参数集配置, 题目类型: 题目类型): 流水线计划 {
  if (题目类型 !== 'dialogue' || 理论.扩展 !== null) return 计划
  return { ...计划, 扩展: null }
}

/** 规划流水线。参考例句只在这一步可见，后续内容规划与成文只能读到计划中的选项和数字。 */
export async function 规划流水线(输入: {
  模型: 模型调用器
  写作任务: string
  题目类型: 题目类型
  人设: 人设参数配置
  理论: 理论参数集配置
  参考例句: readonly string[]
  温度: number
}): Promise<流水线计划> {
  let 指定 = 提取有效理论约束(输入.理论)
  return 输入.模型.调用JSON(
    '流水线规划',
    '你负责为一次写作设计流水线：决定启用哪些语言学理论，并为每个启用的理论确定全部参数。',
    [
      `说话人：${JSON.stringify(输入.人设)}`,
      `任务类型：${获得任务模式标签(输入.题目类型)}`,
      构造任务模式规划约束(输入.题目类型),
      `写作任务：${输入.写作任务}`,
      ...(输入.参考例句.length === 0
        ? []
        : [
            '【说话人的参考例句】',
            ...输入.参考例句.map((例句) => `- ${例句}`),
            '例句只用来判断他怎么说话：怎么起头、句子多长、话说得多肯定、对听众什么态度、怎么收尾。后续写作者看不到例句，只能依据参数写作。',
          ]),
      Object.keys(指定).length === 0
        ? '用户没有指定参数，全部由你决定。'
        : `用户已指定以下参数，必须原样采用，其余参数要与之协调：${JSON.stringify(指定)}`,
      '内容、话语、韵律必须启用。其余理论只启用能体现这个说话人或对这次任务确有帮助的，不用的填 null。',
      `可选理论：${可选理论用途.join('；')}`,
      '参数要体现这个说话人与常人不同的地方，避免一律选择居中的稳妥值，同时彼此不能矛盾。任务本身的要求优先于说话习惯。',
      '韵律的典型句长区间按一个句号到下一个句号的实际字数填写，会用来检查成文。',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(流水线计划Schema))}`,
    ].join('\n'),
    流水线计划Schema.transform((计划) =>
      套用任务模式限制(套用例句句长(套用指定参数(计划, 输入.理论), 输入.理论, 输入.参考例句), 输入.理论, 输入.题目类型),
    ),
    { 温度: 输入.温度 },
  )
}

import { 规划错误 } from './model/ir/plan-errors.js'
import { IR流水线基类, type IR写作输入 } from './model/pipeline/pipeline-base.js'
import {
  IR写作会话,
  IR写作会话快照Schema,
  type IR写作会话快照,
  type 会话推进结果,
  type 步骤说明书,
} from './model/pipeline/writing-session.js'
import {
  人设参数Schema,
  可选风格参数Schema,
  合并风格参数,
  提取人设参数,
  风格参数Schema,
  默认模型配置,
  默认风格参数,
  type IR流水线模型配置,
  type IR流水线配置,
  type 人设参数配置,
  type 可序列化IR流水线配置,
  type 可选风格参数配置,
  type 风格参数配置,
} from './model/runtime/config.js'
import type { 模型调用记录, 流水线调试详情, 理论执行轨迹 } from './model/runtime/debug-types.js'
import { 评价理论参数Schema } from './model/theories/appraisal-theory.js'
import { 内容理论参数Schema } from './model/theories/content-theory.js'
import { 话语理论参数Schema } from './model/theories/discourse-theory.js'
import { 信息结构理论参数Schema } from './model/theories/information-structure-theory.js'
import { 信息裁剪理论参数Schema } from './model/theories/information-trimming-theory.js'
import { 词汇映射理论参数Schema } from './model/theories/lexical-mapping-theory.js'
import { 礼貌理论参数Schema } from './model/theories/politeness-theory.js'
import { 韵律封装理论参数Schema } from './model/theories/prosody-theory.js'
import { 修辞扩展理论参数Schema } from './model/theories/rhetorical-expansion-theory.js'
import { 言语行为理论参数Schema } from './model/theories/speech-act-theory.js'
import { 逐段生成流水线 } from './pipelines/segment-by-segment-pipeline.js'
import { 跳过流水线 } from './pipelines/skip-pipeline.js'
import { 整篇直出流水线 } from './pipelines/whole-text-direct-pipeline.js'

export {
  IR写作会话,
  IR写作会话快照Schema,
  IR流水线基类,
  人设参数Schema,
  信息结构理论参数Schema,
  信息裁剪理论参数Schema,
  修辞扩展理论参数Schema,
  内容理论参数Schema,
  可选风格参数Schema,
  合并风格参数,
  提取人设参数,
  整篇直出流水线,
  礼貌理论参数Schema,
  规划错误,
  言语行为理论参数Schema,
  评价理论参数Schema,
  词汇映射理论参数Schema,
  话语理论参数Schema,
  跳过流水线,
  逐段生成流水线,
  韵律封装理论参数Schema,
  风格参数Schema,
  默认模型配置,
  默认风格参数,
}
export type {
  IR写作会话快照,
  IR写作输入,
  IR流水线模型配置,
  IR流水线配置,
  人设参数配置,
  会话推进结果,
  可序列化IR流水线配置,
  可选风格参数配置,
  模型调用记录,
  步骤说明书,
  流水线调试详情,
  理论执行轨迹,
  风格参数配置,
}

// 这里决定使用什么流水线
export let IR流水线实现 = 整篇直出流水线

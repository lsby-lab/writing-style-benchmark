import { 规划错误 } from './model/ir/plan-errors.js'
import {
  启动单步理论调用,
  启动独立渲染,
  应用载荷覆盖到快照,
  还原IR状态,
  type IR还原状态,
  type 单步理论执行结果,
  type 单步理论提交结果,
  type 步骤历史条目,
  type 独立渲染启动结果,
  type 独立渲染提交结果,
} from './model/pipeline/ir-runtime.js'
import { IR流水线基类, type IR写作输入 } from './model/pipeline/pipeline-base.js'
import {
  查找理论条目,
  查询理论目录,
  理论标识Schema,
  type 理论标识,
  type 理论目录快照,
  type 理论目录条目,
} from './model/pipeline/theory-catalog.js'
import {
  IR写作会话,
  IR写作会话快照Schema,
  type IR写作会话快照,
  type 会话推进结果,
  type 步骤说明书,
} from './model/pipeline/writing-session.js'
import {
  人设参数Schema,
  成文排版参数Schema,
  理论参数集Schema,
  风格参数Schema,
  type IR流水线模型配置,
  type IR流水线配置,
  type 人设参数配置,
  type 可序列化IR流水线配置,
  type 成文排版参数配置,
  type 理论参数集配置,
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
import { 语域理论参数Schema } from './model/theories/register-theory.js'
import { 修辞扩展理论参数Schema } from './model/theories/rhetorical-expansion-theory.js'
import { 言语行为理论参数Schema } from './model/theories/speech-act-theory.js'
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
  启动单步理论调用,
  启动独立渲染,
  应用载荷覆盖到快照,
  成文排版参数Schema,
  整篇直出流水线,
  查找理论条目,
  查询理论目录,
  理论参数集Schema,
  理论标识Schema,
  礼貌理论参数Schema,
  规划错误,
  言语行为理论参数Schema,
  评价理论参数Schema,
  词汇映射理论参数Schema,
  话语理论参数Schema,
  语域理论参数Schema,
  跳过流水线,
  还原IR状态,
  韵律封装理论参数Schema,
  风格参数Schema,
}
export type {
  IR写作会话快照,
  IR写作输入,
  IR流水线模型配置,
  IR流水线配置,
  IR还原状态,
  人设参数配置,
  会话推进结果,
  单步理论执行结果,
  单步理论提交结果,
  可序列化IR流水线配置,
  成文排版参数配置,
  模型调用记录,
  步骤历史条目,
  步骤说明书,
  流水线调试详情,
  独立渲染启动结果,
  独立渲染提交结果,
  理论参数集配置,
  理论执行轨迹,
  理论标识,
  理论目录快照,
  理论目录条目,
  风格参数配置,
}

// 这里决定使用什么流水线
export let IR流水线实现 = 整篇直出流水线

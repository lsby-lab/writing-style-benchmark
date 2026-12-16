import type {
  IR流水线模型配置,
  IR流水线配置,
  人设参数配置,
  可序列化IR流水线配置,
  可选风格参数配置,
  风格参数配置,
} from './model/runtime/config.js'
import type { 模型调用记录, 流水线调试详情, 理论执行轨迹 } from './model/runtime/debug-types.js'
import { 逐段生成流水线 } from './pipelines/segment-by-segment-pipeline.js'
import { 整篇直出流水线 } from './pipelines/whole-text-direct-pipeline.js'

export { 整篇直出流水线, 逐段生成流水线 }
export type {
  IR流水线模型配置,
  IR流水线配置,
  人设参数配置,
  可序列化IR流水线配置,
  可选风格参数配置,
  模型调用记录,
  流水线调试详情,
  理论执行轨迹,
  风格参数配置,
}

// 这里决定使用什么流水线
export let IR流水线实现 = 整篇直出流水线

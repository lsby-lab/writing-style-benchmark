import type { IR流水线模型配置, 风格参数配置 } from './config.js'

export type 模型调用记录 = {
  阶段: string
  轮次: number
  模型: string
  请求参数: Record<string, unknown>
  输入消息: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  原始输出: string
  耗时毫秒: number
  结束原因: string | null
  用量: unknown
  解析错误?: string | undefined
}

export type 理论执行轨迹 = { 理论名称: string; 耗时毫秒: number }

export type 流水线调试详情 = {
  状态: 'completed' | 'failed'
  开始时间: string
  结束时间: string
  总耗时毫秒: number
  写作任务: string
  运行参数: { 模型: Omit<IR流水线模型配置, '密钥'> & { 密钥已配置: boolean }; 风格参数: 风格参数配置 }
  理论轨迹列表: 理论执行轨迹[]
  最终IR快照: unknown
  渲染清单: string
  最终正文: string | null
  模型调用列表: 模型调用记录[]
  错误?: string | undefined
}

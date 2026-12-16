import type { 语言形式生成目标快照 } from '@lsby/lens-box-language-form-lens'
import type { 候选评估详情 } from '../realization/candidates.js'
import type { IR流水线模型配置, 风格参数配置 } from './config.js'

export type { 候选评估详情 } from '../realization/candidates.js'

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

export type 流水线节点轨迹 = {
  节点id: string
  读取槽位: string[]
  写入槽位: string
  耗时毫秒: number
  提及槽位快照: Array<{ 提及key: string; 命题key: string; 槽位值: unknown }>
}

export type 流水线调试详情 = {
  状态: 'completed' | 'failed'
  开始时间: string
  结束时间: string
  总耗时毫秒: number
  写作任务: string
  运行参数: {
    模型: Omit<IR流水线模型配置, '密钥'> & { 密钥已配置: boolean }
    候选数量: number
    风格参数: 风格参数配置
    形式生成目标: 语言形式生成目标快照
  }
  内容记录: unknown
  话语计划: unknown
  初始IR记录: unknown
  语用决策: unknown
  节点轨迹列表: 流水线节点轨迹[]
  最终注解快照: unknown
  渲染清单: string
  候选评估列表: 候选评估详情[]
  候选生成错误: Array<{ 序号: number; 阶段: string; 错误: string }>
  最佳候选序号: number | null
  最终正文: string | null
  模型调用列表: 模型调用记录[]
  错误?: string | undefined
}

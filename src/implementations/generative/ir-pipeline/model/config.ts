import type {
  停顿节奏倾向,
  句长倾向,
  虚词密度倾向,
  语言形式实测指标,
  语言形式生成目标快照,
} from '@lsby/lens-box-language-form-lens'
import { z } from 'zod'

export type IR流水线模型配置 = {
  地址: string
  密钥: string
  模型: string
  是否支持函数调用?: boolean | undefined
  支持温度?: boolean | undefined
  支持JSON模式?: boolean | undefined
}

export type 风格参数配置 = {
  角色名称?: string | undefined
  句长倾向: 句长倾向
  停顿节奏倾向?: 停顿节奏倾向 | undefined
  虚词密度倾向?: 虚词密度倾向 | undefined
  典型句长区间: [number, number]
  偏好结尾标点: '。' | '.' | '？' | '！' | '……' | ''
  心理与姿态描述: string
  权力差: number
  社交距离: number
  听话人称呼?: string | undefined
}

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
  命题槽位快照: Array<{ 命题key: string; 槽位值: unknown }>
}

export type 候选评估详情 = {
  序号: number
  正文: string
  字数: number
  总分: number
  综合分: number
  命中项: string[]
  偏离项: string[]
  实测指标: 语言形式实测指标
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
  传输命题图: unknown
  水合语义快照: unknown
  语用决策: unknown
  节点轨迹列表: 流水线节点轨迹[]
  最终注解快照: unknown
  渲染清单: string
  候选评估列表: 候选评估详情[]
  最佳候选序号: number | null
  最终正文: string | null
  模型调用列表: 模型调用记录[]
  错误?: string | undefined
}

export type IR流水线配置 = {
  模型?: IR流水线模型配置 | undefined
  候选数量?: number | undefined
  风格参数?: 风格参数配置 | undefined
  调试回调?: ((详情: 流水线调试详情) => void) | undefined
}

export type 可序列化IR流水线配置 = {
  模型?: (Omit<IR流水线模型配置, '密钥'> & { 密钥: string }) | undefined
  候选数量?: number | undefined
  风格参数?: 风格参数配置 | undefined
}

/** 生成可安全克隆且不含明文密钥和函数引用的配置快照，供复现信息与基线记录使用。 */
export function 脱敏流水线配置(配置: IR流水线配置): 可序列化IR流水线配置 {
  let 结果: 可序列化IR流水线配置 = {}
  if (配置.模型 !== undefined) {
    结果.模型 = {
      地址: 配置.模型.地址,
      密钥: 配置.模型.密钥 === '' ? '' : '***',
      模型: 配置.模型.模型,
      ...(配置.模型.是否支持函数调用 !== undefined ? { 是否支持函数调用: 配置.模型.是否支持函数调用 } : {}),
      ...(配置.模型.支持温度 !== undefined ? { 支持温度: 配置.模型.支持温度 } : {}),
      ...(配置.模型.支持JSON模式 !== undefined ? { 支持JSON模式: 配置.模型.支持JSON模式 } : {}),
    }
  }
  if (配置.候选数量 !== undefined) 结果.候选数量 = 配置.候选数量
  if (配置.风格参数 !== undefined) 结果.风格参数 = { ...配置.风格参数, 典型句长区间: [...配置.风格参数.典型句长区间] }
  return 结果
}

export let 默认模型配置: IR流水线模型配置 = {
  地址: 'http://127.0.0.1:11434/v1',
  密钥: 'ollama',
  模型: 'gpt-oss-20b',
  是否支持函数调用: true,
}

export let 默认风格参数: 风格参数配置 = {
  角色名称: '冷静观察者',
  句长倾向: '短句为主',
  典型句长区间: [8, 18],
  偏好结尾标点: '。',
  心理与姿态描述: '冷静克制、像一个清醒的观察者在记笔记',
  权力差: 0.2,
  社交距离: 0.6,
}

export let 批量语用决策Schema = z.object({
  命题决策: z.array(
    z.object({
      命题key: z.string().trim().min(1),
      保留该命题: z.boolean(),
      省略题元列表: z.array(z.enum(['施事', '受事', '与事', '工具', '处所', '原因', '目标'])),
      面子威胁度: z.enum(['低', '中', '高']),
      礼貌策略: z.enum(['直接无缓冲', '正礼貌拉近', '负礼貌退让', '隐晦暗示', '嘴硬缓冲']),
      言语行为: z.enum(['断言', '质问', '祈使', '感叹', '反讽']),
      情绪强度: z.number().min(0).max(1),
      谓词目标词: z.string().nullable(),
      实体词替换: z.array(z.object({ 原概念: z.string(), 目标词: z.string() })),
    }),
  ),
})

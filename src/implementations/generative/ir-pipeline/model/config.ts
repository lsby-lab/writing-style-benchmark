import type { 句长倾向 } from '@lsby/lens-box-language-form-lens'
import { z } from 'zod'

export type IR流水线模型配置 = {
  地址: string
  密钥: string
  模型: string
  是否支持函数调用?: boolean | undefined
  支持温度?: boolean | undefined
}

export type 风格参数配置 = {
  角色名称?: string | undefined
  句长倾向: 句长倾向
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
  输入消息: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  原始输出: string
}

export type 流水线调试详情 = {
  传输命题图: unknown
  语用决策: unknown
  渲染清单: string
  候选评估列表: Array<{ 序号: number; 正文: string; 总分: number; 命中项: string[]; 偏离项: string[] }>
  模型调用列表: 模型调用记录[]
}

export type IR流水线配置 = {
  模型?: IR流水线模型配置 | undefined
  候选数量?: number | undefined
  风格参数?: 风格参数配置 | undefined
  调试回调?: ((详情: 流水线调试详情) => void) | undefined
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
  心理与姿态描述: '冷静克制、不绕弯子、不煽情、厌恶空洞排比和鸡汤总结，像一个清醒的观察者在记笔记',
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

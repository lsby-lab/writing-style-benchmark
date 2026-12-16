import type { 停顿节奏倾向, 句长倾向, 虚词密度倾向 } from '@lsby/lens-box-language-form-lens'
import type { 流水线调试详情 } from './debug-types.js'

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

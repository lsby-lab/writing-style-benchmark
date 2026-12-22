import { z } from 'zod'
import { 读取并校验环境 } from './env-provider.js'

let 非空字符串 = z.string().refine((值): boolean => 值.trim() !== '', '不能为空')

let 环境变量模型 = z.object({
  CONFIG_ENCRYPTION: z.enum(['true', 'false']).transform((值): boolean => 值 === 'true'),
  DEEPSEEK_BASE_URL: z.string().url('必须是合法的 HTTP/HTTPS 地址'),
  DEEPSEEK_API_KEY: 非空字符串,
  DEEPSEEK_MODEL: 非空字符串,
  LOCAL_GPT_OSS_20B_BASE_URL: z.string().url('必须是合法的 HTTP/HTTPS 地址'),
  LOCAL_GPT_OSS_20B_API_KEY: 非空字符串,
  LOCAL_GPT_OSS_20B_MODEL: 非空字符串,
  OPENAI_BASE_URL: z.string().url('必须是合法的 HTTP/HTTPS 地址').optional(),
  OPENAI_API_KEY: 非空字符串.optional(),
  OPENAI_MODEL: 非空字符串.optional(),
  OPENROUTER_BASE_URL: z.string().url('必须是合法的 HTTP/HTTPS 地址').optional(),
  OPENROUTER_API_KEY: 非空字符串.optional(),
  OPENROUTER_MODEL: 非空字符串.optional(),
  OPENKODO_BASE_URL: z.string().url('必须是合法的 HTTP/HTTPS 地址').optional(),
  OPENKODO_API_KEY: 非空字符串.optional(),
  OPENKODO_MODEL: 非空字符串.optional(),
})

export type 环境变量配置 = z.infer<typeof 环境变量模型>

let 已缓存配置: 环境变量配置 | null = null

/** 读取并严格校验基准运行所需的环境变量；缺失或格式不符时立即报错。 */
export function 获得环境配置(): 环境变量配置 {
  if (已缓存配置 === null) {
    已缓存配置 = 读取并校验环境(环境变量模型)
  }
  return 已缓存配置
}

/** 取出可选环境变量；缺失时立即报错并指出变量名。 */
export function 要求(值: string | undefined, 名称: string): string {
  if (值 === undefined) throw new Error(`环境文件缺少 ${名称}`)
  return 值
}

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import type { z } from 'zod'
import { 读取环境文件明文 } from '../../../scripts/setup/env-crypto-core.mjs'

let 默认环境文件 = '.env/.env.benchmark'

function 解析项目根目录(): string {
  let 显式指定根目录 = process.env['PROJECT_ROOT_DIR']
  if (显式指定根目录 !== undefined && 显式指定根目录 !== '') return path.resolve(显式指定根目录)
  return fileURLToPath(new URL('../../../', import.meta.url))
}

export function 读取并校验环境<T extends z.ZodRawShape>(schema: z.ZodObject<T>): z.infer<z.ZodObject<T>> {
  let 显式环境文件 = process.env['ENV_FILE_PATH']
  let 环境文件 = 显式环境文件 !== undefined && 显式环境文件 !== '' ? 显式环境文件 : 默认环境文件
  let 项目根目录 = 解析项目根目录()
  let 文件变量 = parseEnv(读取环境文件明文(项目根目录, 环境文件))
  return schema.parse({ ...文件变量, ...process.env })
}

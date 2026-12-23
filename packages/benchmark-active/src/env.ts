import { existsSync } from 'node:fs'
import path from 'node:path'
import { parseEnv } from 'node:util'
import { z } from 'zod'
import { 读取环境文件明文 } from '../../../scripts/setup/env-crypto-core.mjs'

let 默认环境文件 = '.env/.env.benchmark'
let 缓存仓库根目录: string | null = null

function 向上查找标记文件(起始目录: string, 标记文件: string): string {
  let 当前目录 = 起始目录
  while (true) {
    if (existsSync(path.join(当前目录, 标记文件))) return 当前目录
    let 上级目录 = path.dirname(当前目录)
    if (上级目录 === 当前目录) {
      throw new Error(`无法定位目录（未找到 ${标记文件}）：起始路径 ${起始目录}`)
    }
    当前目录 = 上级目录
  }
}

/** 从当前模块所在目录向上查找包含 `pnpm-workspace.yaml` 的目录，作为整个 monorepo 的仓库根目录。 */
export function 获得仓库根目录(): string {
  if (缓存仓库根目录 !== null) return 缓存仓库根目录
  缓存仓库根目录 = 向上查找标记文件(import.meta.dirname, 'pnpm-workspace.yaml')
  return 缓存仓库根目录
}

let 非空字符串 = z.string().refine((值): boolean => 值.trim() !== '', '不能为空')

let 环境变量模型 = z.object({
  OPENKODO_BASE_URL: z.string().url('必须是合法的 HTTP/HTTPS 地址').optional(),
  OPENKODO_API_KEY: 非空字符串.optional(),
  OPENKODO_MODEL: 非空字符串.optional(),
})

export type 环境变量配置 = z.infer<typeof 环境变量模型>

let 已缓存配置: 环境变量配置 | null = null

/** 读取并校验流水线基准运行所需的环境变量；缺失或格式不符时立即报错。 */
export function 获得环境配置(): 环境变量配置 {
  if (已缓存配置 === null) {
    let 显式指定根目录 = process.env['PROJECT_ROOT_DIR']
    let 项目根目录 =
      显式指定根目录 !== undefined && 显式指定根目录 !== '' ? path.resolve(显式指定根目录) : 获得仓库根目录()
    let 显式环境文件 = process.env['ENV_FILE_PATH']
    let 环境文件 = 显式环境文件 !== undefined && 显式环境文件 !== '' ? 显式环境文件 : 默认环境文件
    let 文件变量 = parseEnv(读取环境文件明文(项目根目录, 环境文件))
    已缓存配置 = 环境变量模型.parse(文件变量)
  }
  return 已缓存配置
}

/** 取出可选环境变量；缺失时立即报错并指出变量名。 */
export function 要求(值: string | undefined, 名称: string): string {
  if (值 === undefined) throw new Error(`环境文件缺少 ${名称}`)
  return 值
}

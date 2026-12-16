import { existsSync } from 'node:fs'
import path from 'node:path'

let 缓存仓库根目录: string | null = null
let 缓存包根目录: string | null = null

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

/** 从当前模块所在目录向上查找包含 `package.json` 的目录，作为当前 `benchmark` 包的根目录。 */
export function 获得包根目录(): string {
  if (缓存包根目录 !== null) return 缓存包根目录
  缓存包根目录 = 向上查找标记文件(import.meta.dirname, 'package.json')
  return 缓存包根目录
}

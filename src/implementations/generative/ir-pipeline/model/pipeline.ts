import type { 流水线节点轨迹 } from './config.js'
import type {
  信息裁剪注解,
  原子命题,
  命题注解容器,
  命题算子,
  完整注解表,
  形式化IR,
  标准注解映射,
  注解节点,
  话语实体,
} from './ir.js'

export type 通用注解节点<扩展注解 extends Record<string, unknown> = Record<never, never>> = {
  [K in keyof 完整注解表<扩展注解>]: 注解节点<扩展注解, keyof 完整注解表<扩展注解>, K>
}[keyof 完整注解表<扩展注解>]

/** 运行前静态安检：保证所有节点读取的槽位都在前置节点中产出，且不发生隐式覆盖。 */
export function 校验流水线护栏<扩展注解 extends Record<string, unknown> = Record<never, never>>(
  节点列表: readonly 通用注解节点<扩展注解>[],
): void {
  if (节点列表.length > 20) {
    throw new Error(`流水线节点数过多（${节点列表.length} > 20），请精简或合并节点`)
  }
  let 已产出槽位 = new Set<keyof 完整注解表<扩展注解>>()
  for (let 节点 of 节点列表) {
    for (let 依赖槽 of 节点.读取槽位) {
      if (已产出槽位.has(依赖槽) === false) {
        throw new Error(`流水线护栏拦截：节点「${节点.节点id}」依赖前置槽位「${String(依赖槽)}」，但此前尚未产出`)
      }
    }
    if (已产出槽位.has(节点.写入槽位)) {
      throw new Error(`流水线护栏拦截：节点「${节点.节点id}」重复写入槽位「${String(节点.写入槽位)}」`)
    }
    已产出槽位.add(节点.写入槽位)
  }
}

function 序列化单条槽位值(槽位名: string, 值: unknown, 命题反查key?: Map<原子命题, string>): unknown {
  if (值 === null || 值 === undefined) return 值
  if (槽位名 === '词汇映射' && typeof 值 === 'object' && '实体目标词表' in 值) {
    let 词汇值 = 值 as StandardLexicalLike
    return {
      谓词目标词: 词汇值.谓词目标词,
      实体目标词表: [...词汇值.实体目标词表.entries()].map(([实体, 目标词]) => ({
        原概念: 实体.概念原型,
        实体类别: 实体.实体类别,
        目标词,
      })),
    }
  }
  if (槽位名 === '信息裁剪' && typeof 值 === 'object' && '并入目标命题' in 值) {
    let 裁剪值 = 值 as 信息裁剪注解
    return {
      保留该命题: 裁剪值.保留该命题,
      省略题元列表: 裁剪值.省略题元列表,
      并入目标命题:
        裁剪值.并入目标命题 === null ? null : (命题反查key?.get(裁剪值.并入目标命题) ?? 裁剪值.并入目标命题.谓词),
    }
  }
  return 值
}

type StandardLexicalLike = { 谓词目标词: string | null; 实体目标词表: Map<话语实体, string> }

/** 将包含 Map 与对象引用的形式化 IR 转换为纯 JSON 可读快照，用于调试与基线落盘。 */
export function 序列化IR快照<扩展注解 extends Record<string, unknown> = Record<never, never>>(
  ir: 形式化IR<扩展注解>,
  命题反查key?: Map<原子命题, string>,
): unknown {
  let 命题键 = (命题: 原子命题, 下标?: number): string =>
    命题反查key?.get(命题) ?? (下标 !== undefined ? `p${下标 + 1}` : 命题.谓词)

  let 命题快照列表 = ir.语义核.命题列表.map((命题, 下标) => {
    let key = 命题键(命题, 下标)
    let 容器 = ir.命题注解.get(命题)
    let 注解快照: Record<string, unknown> = {}
    if (容器 !== undefined) {
      for (let [槽位, 值] of Object.entries(容器)) {
        注解快照[槽位] = 序列化单条槽位值(槽位, 值, 命题反查key)
      }
    }
    return {
      key,
      谓词: 命题.谓词,
      论元表: Object.fromEntries(
        Object.entries(命题.论元表).map(([角色, 实体]) => [角色, { 概念原型: 实体.概念原型, 实体类别: 实体.实体类别 }]),
      ),
      算子: 命题.算子,
      时体: 命题.时体,
      注解: 注解快照,
    }
  })

  return {
    语境: ir.语境,
    语义核: {
      命题数: ir.语义核.命题列表.length,
      修辞边数: ir.语义核.修辞边列表.length,
      修辞边列表: ir.语义核.修辞边列表.map((边) => ({
        源key: 命题键(边.源命题),
        目标key: 命题键(边.目标命题),
        关系: 边.关系,
        ...(边.反事实 === true ? { 反事实: true } : {}),
      })),
    },
    命题列表: 命题快照列表,
  }
}

export type 流水线执行选项 = {
  命题反查key?: Map<原子命题, string> | undefined
  节点完成回调?: ((轨迹: 流水线节点轨迹) => void) | undefined
}

/** 按拓扑顺序执行所有注解节点，保持非异变，返回填好注解的新 IR。 */
export async function 执行注解流水线<扩展注解 extends Record<string, unknown> = Record<never, never>>(
  初始IR: 形式化IR<扩展注解>,
  节点列表: readonly 通用注解节点<扩展注解>[],
  选项?: 流水线执行选项,
): Promise<形式化IR<扩展注解>> {
  校验流水线护栏(节点列表)

  let 当前注解 = new Map<原子命题, 命题注解容器<扩展注解>>()
  for (let 命题 of 初始IR.语义核.命题列表) {
    let 已有 = 初始IR.命题注解.get(命题)
    当前注解.set(命题, 已有 === undefined ? {} : { ...已有 })
  }

  for (let 节点 of 节点列表) {
    let 切片输入 = new Map<原子命题, Partial<命题注解容器<扩展注解>>>()
    for (let 命题 of 初始IR.语义核.命题列表) {
      let 容器 = 当前注解.get(命题)
      let 切片: Partial<命题注解容器<扩展注解>> = {}
      if (容器 !== undefined) {
        for (let 键 of 节点.读取槽位) {
          let 值 = 容器[键]
          if (值 !== undefined) {
            切片 = { ...切片, [键]: 值 }
          }
        }
      }
      切片输入.set(命题, 切片)
    }

    let 节点开始 = Date.now()
    let 本步产出 = await 节点.执行({
      语境: 初始IR.语境,
      语义核: 初始IR.语义核,
      已有注解: 切片输入 as Map<原子命题, Pick<命题注解容器<扩展注解>, keyof 完整注解表<扩展注解>>>,
    })
    let 节点耗时 = Date.now() - 节点开始

    for (let [命题, 槽值] of 本步产出.entries()) {
      let 原容器 = 当前注解.get(命题) ?? {}
      当前注解.set(命题, { ...原容器, [节点.写入槽位]: 槽值 })
    }

    if (选项?.节点完成回调 !== undefined) {
      let 命题槽位快照 = 初始IR.语义核.命题列表.map((命题, 下标) => ({
        命题key: 选项.命题反查key?.get(命题) ?? `p${下标 + 1}`,
        槽位值: 序列化单条槽位值(String(节点.写入槽位), 本步产出.get(命题), 选项.命题反查key),
      }))
      选项.节点完成回调({
        节点id: 节点.节点id,
        读取槽位: 节点.读取槽位.map(String),
        写入槽位: String(节点.写入槽位),
        耗时毫秒: 节点耗时,
        命题槽位快照,
      })
    }
  }

  return { 语境: 初始IR.语境, 语义核: 初始IR.语义核, 命题注解: 当前注解 }
}

function 格式化算子辖域(算子列表: readonly 命题算子[]): string {
  if (算子列表.length === 0) return '算子=无（直接肯定）'
  if (算子列表.length === 1) {
    return 算子列表[0] === '否定'
      ? '算子(由外到内)=[否定]（必须否定，严禁写成肯定！）'
      : `算子(由外到内)=[${算子列表[0]}]`
  }
  return `算子(由外到内)=[${算子列表.join(' → ')}]（严格按外层辖域包裹内层，如 否定→必然=不一定/并非必然，必然→否定=一定不/绝不）`
}

function 格式化裁剪后命题(
  命题: 原子命题,
  裁剪: 信息裁剪注解 | undefined,
  词汇: 标准注解映射['词汇映射'] | undefined,
  近期出现实体: Set<话语实体>,
): string {
  let 省略集合 = new Set(裁剪?.省略题元列表 ?? [])
  let 谓词文本 = 词汇?.谓词目标词 ?? 命题.谓词
  let 论元文本列表: string[] = []
  for (let [角色, 实体] of Object.entries(命题.论元表)) {
    if (省略集合.has(角色 as keyof typeof 命题.论元表)) continue
    let 词 = 词汇?.实体目标词表.get(实体) ?? 实体.概念原型
    let 指代提示 = 近期出现实体.has(实体) ? `${词}(前句刚提过，请用代词或承前省略，勿重复全称)` : 词
    论元文本列表.push(`${角色}=${指代提示}`)
    近期出现实体.add(实体)
  }
  let 论元串 = 论元文本列表.length > 0 ? 论元文本列表.join(', ') : '无显式论元'
  let 算子提示 = 格式化算子辖域(命题.算子)
  return `[${算子提示} | 时体=${命题.时体}] ${谓词文本}(${论元串})`
}

/** 将填充完毕的 IR 编译为供表层渲染器严格执行的逐句指令清单。 */
export function 编译IR渲染清单(ir: 形式化IR): string {
  let 命题编号 = new Map<原子命题, number>()
  ir.语义核.命题列表.forEach((命题, 下标) => 命题编号.set(命题, 下标 + 1))

  let 逻辑关系行 = ir.语义核.修辞边列表.map((边) => {
    let 源 = 命题编号.get(边.源命题) ?? '?'
    let 目标 = 命题编号.get(边.目标命题) ?? '?'
    let 关系文本 = 边.反事实 === true ? `${边.关系}·反事实（假设与事实相反，如“要是当时……就……”）` : 边.关系
    return `- 命题${源} --(${关系文本})--> 命题${目标}`
  })

  let 命题指令行: string[] = []
  let 近期出现实体 = new Set<话语实体>()
  for (let 命题 of ir.语义核.命题列表) {
    let 序号 = 命题编号.get(命题) ?? 0
    let 注解 = ir.命题注解.get(命题)
    if (注解?.信息裁剪?.保留该命题 === false) {
      命题指令行.push(`- 命题${序号}：[已裁剪留白，不输出]`)
      continue
    }
    let 语义骨架 = 格式化裁剪后命题(命题, 注解?.信息裁剪, 注解?.词汇映射, 近期出现实体)
    if (近期出现实体.size > 4) {
      let 保留 = [...近期出现实体].slice(-3)
      近期出现实体 = new Set(保留)
    }
    let 并入提示 =
      注解?.信息裁剪?.并入目标命题 !== undefined && 注解.信息裁剪.并入目标命题 !== null
        ? `；并入命题${命题编号.get(注解.信息裁剪.并入目标命题) ?? '?'}`
        : ''
    let 行为提示 = 注解?.言语行为 !== undefined ? JSON.stringify(注解.言语行为) : '自然陈述'
    let 礼貌提示 = 注解?.礼貌策略 !== undefined ? `${注解.礼貌策略.策略}(威胁=${注解.礼貌策略.面子威胁度})` : '默认'
    let 韵律提示 =
      注解?.韵律封装 !== undefined
        ? `字数${注解.韵律封装.目标字数区间[0]}~${注解.韵律封装.目标字数区间[1]}，前摇=${注解.韵律封装.句首挂件 ?? '无'}，尾词=${注解.韵律封装.句尾助词 ?? '无'}，标点=${注解.韵律封装.结尾标点}`
        : '自然断句'
    命题指令行.push(
      `- 命题${序号}：${语义骨架}${并入提示}\n  言语行为：${行为提示} | 礼貌策略：${礼貌提示} | 韵律：${韵律提示}`,
    )
  }

  return [
    `【交际语境】话题=${ir.语境.语场话题}，媒介=${ir.语境.语式媒介}，权力差=${ir.语境.权力差}，社交距离=${ir.语境.社交距离}`,
    '【修辞逻辑连接】',
    ...(逻辑关系行.length > 0 ? 逻辑关系行 : ['- 顺序展开']),
    '【逐命题渲染规范（仅依据下列命题渲染，不新增命题外内容）】',
    ...命题指令行,
  ].join('\n')
}

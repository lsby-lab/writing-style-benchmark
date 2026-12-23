export type JSON路径段 = string | number

export type 合并冲突 = Readonly<{
  路径: readonly JSON路径段[]
  路径文本: string
  基线值: unknown
  甲值: unknown
  乙值: unknown
}>

export type 冲突裁决 =
  | Readonly<{ 路径文本: string; 决策: '取甲' }>
  | Readonly<{ 路径文本: string; 决策: '取乙' }>
  | Readonly<{ 路径文本: string; 决策: '自定义'; 自定义值: unknown }>

export type 冲突裁决器 = (冲突列表: readonly 合并冲突[]) => Promise<readonly 冲突裁决[]>

function 是普通对象(值: unknown): 值 is Record<string, unknown> {
  return typeof 值 === 'object' && 值 !== null && !Array.isArray(值)
}

export function 路径转文本(路径: readonly JSON路径段[]): string {
  let 文本 = ''
  for (let 段 of 路径) {
    if (typeof 段 === 'number') {
      文本 += `[${String(段)}]`
    } else {
      文本 += 文本 === '' ? 段 : `.${段}`
    }
  }
  return 文本 === '' ? '$' : 文本
}

/** 判别联合用来区分变体的字段；取值不同的两个对象是不同种类的数据，字段之间没有对应关系。 */
let 判别字段列表 = ['类型', '类别', '行为'] as const

function 属于同一变体(对象列表: readonly Record<string, unknown>[]): boolean {
  return 判别字段列表.every((字段) => 对象列表.every((对象) => 对象[字段] === 对象列表[0]?.[字段]))
}

/** 递归比较两个纯 JSON 值是否结构等价。 */
export function 深度相等(甲: unknown, 乙: unknown): boolean {
  if (Object.is(甲, 乙)) return true
  if (Array.isArray(甲) && Array.isArray(乙)) {
    if (甲.length !== 乙.length) return false
    for (let i = 0; i < 甲.length; i++) {
      if (!深度相等(甲[i], 乙[i])) return false
    }
    return true
  }
  if (是普通对象(甲) && 是普通对象(乙)) {
    let 键甲 = Object.keys(甲).filter((k) => 甲[k] !== undefined)
    let 键乙 = Object.keys(乙).filter((k) => 乙[k] !== undefined)
    if (键甲.length !== 键乙.length) return false
    for (let 键 of 键甲) {
      if (!Object.prototype.hasOwnProperty.call(乙, 键) || 乙[键] === undefined) return false
      if (!深度相等(甲[键], 乙[键])) return false
    }
    return true
  }
  return false
}

/** 深拷贝纯 JSON 数据，确保节点修改不会污染上游对象。 */
export function 深拷贝<T>(值: T): T {
  return structuredClone(值)
}

/**
 * 对三份纯 JSON 数据执行结构化三方合并（Three-way Merge）。
 * 仅当甲、乙对同一位置做出不同修改时产生冲突记录；未冲突部分自动合并。
 * 双方各自新建了同一位置的对象时按字段合并；判别字段不一致的对象整体视为一处冲突。
 */
export function 三方合并JSON(
  基线: unknown,
  甲: unknown,
  乙: unknown,
  当前路径: readonly JSON路径段[] = [],
): { 结果: unknown; 冲突列表: 合并冲突[] } {
  if (深度相等(甲, 乙)) return { 结果: 深拷贝(甲), 冲突列表: [] }
  if (深度相等(甲, 基线)) return { 结果: 深拷贝(乙), 冲突列表: [] }
  if (深度相等(乙, 基线)) return { 结果: 深拷贝(甲), 冲突列表: [] }

  if (Array.isArray(基线) && Array.isArray(甲) && Array.isArray(乙)) {
    if (基线.length === 甲.length && 基线.length === 乙.length) {
      let 结果数组: unknown[] = []
      let 冲突列表: 合并冲突[] = []
      for (let i = 0; i < 基线.length; i++) {
        let 子合并 = 三方合并JSON(基线[i], 甲[i], 乙[i], [...当前路径, i])
        结果数组.push(子合并.结果)
        冲突列表.push(...子合并.冲突列表)
      }
      return { 结果: 结果数组, 冲突列表 }
    }
  }

  let 对象基线 = 基线 === undefined ? {} : 基线
  if (
    是普通对象(对象基线) &&
    是普通对象(甲) &&
    是普通对象(乙) &&
    属于同一变体(基线 === undefined ? [甲, 乙] : [对象基线, 甲, 乙])
  ) {
    let 键集合 = new Set<string>([...Object.keys(对象基线), ...Object.keys(甲), ...Object.keys(乙)])
    let 结果对象: Record<string, unknown> = {}
    let 冲突列表: 合并冲突[] = []
    for (let 键 of 键集合) {
      let b值 = 对象基线[键]
      let a值 = 甲[键]
      let c值 = 乙[键]
      if (a值 === undefined && c值 === undefined && b值 === undefined) continue
      let 子合并 = 三方合并JSON(b值, a值, c值, [...当前路径, 键])
      if (子合并.结果 !== undefined) {
        结果对象[键] = 子合并.结果
      }
      冲突列表.push(...子合并.冲突列表)
    }
    return { 结果: 结果对象, 冲突列表 }
  }

  return {
    结果: 深拷贝(甲),
    冲突列表: [{ 路径: 当前路径, 路径文本: 路径转文本(当前路径), 基线值: 基线, 甲值: 甲, 乙值: 乙 }],
  }
}

export function 按路径设置JSON(根: unknown, 路径: readonly JSON路径段[], 新值: unknown): unknown {
  if (路径.length === 0) return 深拷贝(新值)
  let [首段, ...余下] = 路径
  if (首段 === undefined) return 深拷贝(新值)

  if (typeof 首段 === 'number') {
    if (!Array.isArray(根)) throw new Error(`路径期望数组，实际为 ${typeof 根}`)
    let 副本: unknown[] = Array.from<unknown>(根)
    副本[首段] = 按路径设置JSON(副本[首段], 余下, 新值)
    return 副本
  }

  if (!是普通对象(根)) throw new Error(`路径期望对象，实际为 ${typeof 根}`)
  let 副本: Record<string, unknown> = { ...根 }
  if (余下.length === 0 && 新值 === undefined) {
    delete 副本[首段]
  } else {
    副本[首段] = 按路径设置JSON(副本[首段], 余下, 新值)
  }
  return 副本
}

export async function 合并并裁决JSON(基线: unknown, 甲: unknown, 乙: unknown, 裁决器?: 冲突裁决器): Promise<unknown> {
  let { 结果, 冲突列表 } = 三方合并JSON(基线, 甲, 乙)
  if (冲突列表.length === 0) return 结果
  if (裁决器 === undefined) {
    throw new Error(
      `分支合并存在 ${String(冲突列表.length)} 处冲突，且未配置冲突裁决器：${冲突列表.map((c) => c.路径文本).join('、')}`,
    )
  }
  let 裁决们 = await 裁决器(冲突列表)
  let 裁决表 = new Map(裁决们.map((item) => [item.路径文本, item]))
  let 最终结果 = 结果
  for (let 冲突 of 冲突列表) {
    let 裁决 = 裁决表.get(冲突.路径文本)
    if (裁决 === undefined) {
      throw new Error(`冲突裁决器未对路径「${冲突.路径文本}」给出裁决`)
    }
    if (裁决.决策 === '取甲') {
      最终结果 = 按路径设置JSON(最终结果, 冲突.路径, 冲突.甲值)
    } else if (裁决.决策 === '取乙') {
      最终结果 = 按路径设置JSON(最终结果, 冲突.路径, 冲突.乙值)
    } else {
      最终结果 = 按路径设置JSON(最终结果, 冲突.路径, 裁决.自定义值)
    }
  }
  return 最终结果
}

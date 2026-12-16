import { z } from 'zod'

export type 话语实体 = { 概念原型: string; 实体类别: '人称' | '事物' | '抽象概念' | '事件' }

export type 题元角色 = '施事' | '受事' | '与事' | '工具' | '处所' | '原因' | '目标'
/** 命题算子，按从外到内顺序作用于原子命题。 */
export type 命题算子 = '否定' | '可能' | '必然'
export type 时体状态 = '已然' | '进行' | '未然' | '恒常' | '习惯重复'

/** 算子按从外到内排列，空列表表示无算子（直接肯定陈述）。 */
export type 原子命题 = { 谓词: string; 论元表: Partial<Record<题元角色, 话语实体>>; 算子: 命题算子[]; 时体: 时体状态 }

export type 修辞关系类型 = '因果' | '条件' | '转折' | '让步' | '背景' | '并列' | '递进'

export type 修辞结构边 = { 源命题: 原子命题; 目标命题: 原子命题; 关系: 修辞关系类型; 反事实?: boolean }

export type 真值命题图 = { 命题列表: 原子命题[]; 修辞边列表: 修辞结构边[] }

export type 交际语境 = {
  语场话题: string
  语式媒介: '即时对话' | '短评吐槽' | '正式长文' | '独白'
  说话人: 话语实体
  听话人: 话语实体
  权力差: number
  社交距离: number
}

export type 信息裁剪注解 = { 保留该命题: boolean; 省略题元列表: 题元角色[]; 并入目标命题: 原子命题 | null }

export type 言语行为注解 =
  | { 行为: '断言'; 确定度: number }
  | { 行为: '质问'; 针对题元: 题元角色; 挑衅度: number }
  | { 行为: '祈使'; 强迫度: number }
  | { 行为: '感叹'; 情绪极性: '正面' | '负面' | '惊讶' }
  | { 行为: '反讽'; 字面反转: true }

export type 礼貌策略注解 = {
  面子威胁度: '低' | '中' | '高'
  策略: '直接无缓冲' | '正礼貌拉近' | '负礼貌退让' | '隐晦暗示' | '嘴硬缓冲'
}

export type 词汇映射注解 = { 谓词目标词: string | null; 实体目标词表: Map<话语实体, string> }

export type 韵律封装注解 = {
  句首挂件: string | null
  句尾助词: string | null
  目标字数区间: [number, number]
  结尾标点: '。' | '.' | '？' | '！' | '……' | ''
}

export type 标准注解映射 = {
  信息裁剪: 信息裁剪注解
  言语行为: 言语行为注解
  礼貌策略: 礼貌策略注解
  词汇映射: 词汇映射注解
  韵律封装: 韵律封装注解
}

export type 完整注解表<扩展注解 extends Record<string, unknown> = Record<never, never>> = 标准注解映射 & 扩展注解

export type 命题注解容器<扩展注解 extends Record<string, unknown> = Record<never, never>> = {
  [K in keyof 完整注解表<扩展注解>]?: 完整注解表<扩展注解>[K]
}

export type 形式化IR<扩展注解 extends Record<string, unknown> = Record<never, never>> = {
  语境: 交际语境
  语义核: 真值命题图
  命题注解: Map<原子命题, 命题注解容器<扩展注解>>
}

export type 注解节点<
  扩展注解 extends Record<string, unknown>,
  读取键 extends keyof 完整注解表<扩展注解>,
  写入键 extends keyof 完整注解表<扩展注解>,
> = {
  节点id: string
  读取槽位: 读取键[]
  写入槽位: 写入键
  执行: (输入: {
    语境: 交际语境
    语义核: 真值命题图
    已有注解: Map<原子命题, Pick<命题注解容器<扩展注解>, 读取键>>
  }) => Promise<Map<原子命题, 完整注解表<扩展注解>[写入键]>> | Map<原子命题, 完整注解表<扩展注解>[写入键]>
}

let 题元角色Schema = z.enum(['施事', '受事', '与事', '工具', '处所', '原因', '目标'])
let 命题算子Schema = z.enum(['否定', '可能', '必然'])
let 时体状态Schema = z.enum(['已然', '进行', '未然', '恒常', '习惯重复'])
let 修辞关系Schema = z.enum(['因果', '条件', '转折', '让步', '背景', '并列', '递进'])

/** 边界反序列化专用 DTO：仅在解析大模型 JSON 输出时使用，进入内存后立即水合为纯引用图。 */
export let 命题图传输Schema = z
  .object({
    核心话题: z.string().trim().min(1).optional(),
    实体列表: z
      .array(
        z.object({
          key: z.string().trim().min(1),
          概念原型: z.string().trim().min(1),
          实体类别: z.enum(['人称', '事物', '抽象概念', '事件']),
        }),
      )
      .min(1),
    命题列表: z
      .array(
        z.object({
          key: z.string().trim().min(1),
          谓词: z.string().trim().min(1),
          论元: z.array(z.object({ 角色: 题元角色Schema, 实体key: z.string().trim().min(1) })),
          算子: z.array(命题算子Schema),
          时体: 时体状态Schema,
        }),
      )
      .min(1),
    修辞边列表: z.array(
      z.object({
        源key: z.string().trim().min(1),
        目标key: z.string().trim().min(1),
        关系: 修辞关系Schema,
        反事实: z.boolean().optional(),
      }),
    ),
  })
  .superRefine((数据, 上下文) => {
    let 实体集合 = new Set(数据.实体列表.map((e) => e.key))
    let 命题集合 = new Set(数据.命题列表.map((p) => p.key))
    for (let 命题 of 数据.命题列表) {
      for (let 论元 of 命题.论元) {
        if (实体集合.has(论元.实体key) === false) {
          上下文.addIssue({
            code: z.ZodIssueCode.custom,
            message: `命题 ${命题.key} 引用了不存在的实体key: ${论元.实体key}`,
          })
        }
      }
    }
    for (let 边 of 数据.修辞边列表) {
      if (命题集合.has(边.源key) === false || 命题集合.has(边.目标key) === false) {
        上下文.addIssue({
          code: z.ZodIssueCode.custom,
          message: `修辞边引用了不存在的命题key: ${边.源key} -> ${边.目标key}（必须严格引用命题列表中的 key）`,
        })
      }
      if (边.反事实 === true && 边.关系 !== '条件') {
        上下文.addIssue({
          code: z.ZodIssueCode.custom,
          message: `只有「条件」修辞边可以标记 反事实=true，当前边 ${边.源key} -> ${边.目标key} 的关系为 ${边.关系}`,
        })
      }
    }
  })

export type 命题图传输数据 = z.infer<typeof 命题图传输Schema>

export type 水合结果 = { 语义核: 真值命题图; 命题key表: Map<string, 原子命题>; 命题反查key: Map<原子命题, string> }

/** 将带临时 key 的 JSON 命题图水合为纯对象引用的真值命题图，同时校验无悬空引用。 */
export function 水合真值命题图(原始: 命题图传输数据): 水合结果 {
  let 实体表 = new Map<string, 话语实体>()
  for (let 实体项 of 原始.实体列表) {
    if (实体表.has(实体项.key)) {
      throw new Error(`重复的实体 key：${实体项.key}`)
    }
    实体表.set(实体项.key, { 概念原型: 实体项.概念原型, 实体类别: 实体项.实体类别 })
  }

  let 命题key表 = new Map<string, 原子命题>()
  let 命题反查key = new Map<原子命题, string>()
  let 命题列表: 原子命题[] = []

  for (let 命题项 of 原始.命题列表) {
    if (命题key表.has(命题项.key)) {
      throw new Error(`重复的命题 key：${命题项.key}`)
    }
    let 论元表: Partial<Record<题元角色, 话语实体>> = {}
    for (let 论元项 of 命题项.论元) {
      let 实体 = 实体表.get(论元项.实体key)
      if (实体 === undefined) {
        throw new Error(`命题 ${命题项.key} 引用了不存在的实体 key：${论元项.实体key}`)
      }
      论元表[论元项.角色] = 实体
    }
    let 命题: 原子命题 = { 谓词: 命题项.谓词, 论元表, 算子: 命题项.算子, 时体: 命题项.时体 }
    命题key表.set(命题项.key, 命题)
    命题反查key.set(命题, 命题项.key)
    命题列表.push(命题)
  }

  let 修辞边列表: 修辞结构边[] = []
  for (let 边 of 原始.修辞边列表) {
    let 源命题 = 命题key表.get(边.源key)
    let 目标命题 = 命题key表.get(边.目标key)
    if (源命题 === undefined || 目标命题 === undefined) {
      throw new Error(`修辞边引用了不存在的命题：${边.源key} -> ${边.目标key}`)
    }
    修辞边列表.push({ 源命题, 目标命题, 关系: 边.关系, ...(边.反事实 === true ? { 反事实: true } : {}) })
  }

  return { 语义核: { 命题列表, 修辞边列表 }, 命题key表, 命题反查key }
}

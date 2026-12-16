import type { 内容模型, 话语实体, 题元角色 } from './content-model.js'
import type { 命题提及, 话语计划 } from './discourse-plan.js'
import { 注解流水线, type 流水线执行选项, type 通用注解节点 } from './pipeline.js'

export type { 原子命题, 命题算子, 时体状态, 话语实体, 题元角色 } from './content-model.js'

export type 交际语境 = {
  语场话题: string
  语式媒介: '即时对话' | '短评吐槽' | '正式长文' | '独白'
  说话人: 话语实体
  听话人: 话语实体
  权力差: number
  社交距离: number
}
export type 信息裁剪注解 = { 保留该提及: boolean; 省略题元列表: readonly 题元角色[]; 并入目标提及: 命题提及 | null }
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
export type 词汇映射注解 = { 谓词目标词: string | null; 实体目标词表: ReadonlyMap<话语实体, string> }
export type 韵律封装注解 = {
  句首挂件: string | null
  句尾助词: string | null
  目标字数区间: readonly [number, number]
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
export type 提及注解容器<扩展注解 extends Record<string, unknown> = Record<never, never>> = {
  [K in keyof 完整注解表<扩展注解>]?: 完整注解表<扩展注解>[K]
}
export type 注解节点<
  扩展注解 extends Record<string, unknown>,
  读取键 extends keyof 完整注解表<扩展注解>,
  写入键 extends keyof 完整注解表<扩展注解>,
> = {
  节点id: string
  读取槽位: readonly 读取键[]
  写入槽位: 写入键
  执行: (输入: {
    语境: 交际语境
    内容: 内容模型
    话语: 话语计划
    已有注解: ReadonlyMap<命题提及, Partial<Pick<提及注解容器<扩展注解>, 读取键>>>
  }) =>
    | Promise<ReadonlyMap<命题提及, 完整注解表<扩展注解>[写入键]>>
    | ReadonlyMap<命题提及, 完整注解表<扩展注解>[写入键]>
}

/**
 * 形式化IR将同一份内容与话语计划结合为可表达的作品。
 * 它独立保存每次提及的注解，负责受控写入、表达覆盖检查及完整记录的导出。
 */
export class 形式化IR<扩展注解 extends Record<string, unknown> = Record<never, never>> {
  private readonly 语境: 交际语境
  private readonly 内容: 内容模型
  private readonly 话语: 话语计划
  private readonly 提及注解 = new Map<命题提及, 提及注解容器<扩展注解>>()

  public constructor(输入: {
    语境: 交际语境
    内容: 内容模型
    话语: 话语计划
    提及注解?: ReadonlyMap<命题提及, 提及注解容器<扩展注解>>
  }) {
    if (输入.话语.属于内容(输入.内容) === false) throw new Error('话语计划与内容模型不属于同一作品')
    this.语境 = structuredClone(输入.语境)
    this.内容 = 输入.内容
    this.话语 = 输入.话语
    for (let [提及, 容器] of 输入.提及注解 ?? []) {
      this.话语.获得所属片段(提及)
      this.提及注解.set(提及, this.拷贝注解(容器))
    }
  }
  public 获得内容(): 内容模型 {
    return this.内容
  }
  public 获得话语(): 话语计划 {
    return this.话语
  }
  public 获得语境(): 交际语境 {
    return structuredClone(this.语境)
  }
  public 获得提及注解(提及: 命题提及): 提及注解容器<扩展注解> {
    this.话语.获得所属片段(提及)
    return this.拷贝注解(this.提及注解.get(提及) ?? {})
  }
  public async 完成注解(
    节点列表: readonly 通用注解节点<扩展注解>[],
    选项?: 流水线执行选项,
  ): Promise<形式化IR<扩展注解>> {
    return new 注解流水线(节点列表).执行(this, 选项)
  }
  public 校验表达覆盖(): void {
    let 覆盖 = new Set<string>()
    for (let 提及 of this.话语.获得提及列表()) {
      let 裁剪 = this.提及注解.get(提及)?.信息裁剪
      if (裁剪 === undefined) throw new Error(`提及 ${提及.key} 缺少信息裁剪注解`)
      if (裁剪.保留该提及) 覆盖.add(提及.命题.key)
      let 已访问 = new Set<命题提及>([提及])
      let 当前 = 提及
      let 目标 = 裁剪.并入目标提及
      while (目标 !== null) {
        if (已访问.has(目标)) throw new Error(`提及 ${提及.key} 的合并形成环`)
        if (this.话语.获得所属片段(当前) !== this.话语.获得所属片段(目标)) throw new Error('提及只能在同一片段内合并')
        let 目标裁剪 = this.提及注解.get(目标)?.信息裁剪
        if (目标裁剪 === undefined || 目标裁剪.保留该提及 === false) throw new Error('合并目标提及必须保留')
        if (裁剪.保留该提及 === false) throw new Error('合并的提及必须保留其内容')
        已访问.add(目标)
        当前 = 目标
        目标 = 目标裁剪.并入目标提及
      }
    }
    for (let 命题 of this.内容.获得命题列表()) {
      if (覆盖.has(命题.key) === false) throw new Error(`裁剪导致命题 ${命题.key} 的全部提及丢失`)
    }
  }
  public async 执行注解节点<K extends keyof 完整注解表<扩展注解>>(
    节点: 注解节点<扩展注解, keyof 完整注解表<扩展注解>, K>,
    选项?: 流水线执行选项,
  ): Promise<形式化IR<扩展注解>> {
    let 提及列表 = this.话语.获得提及列表()
    let 提及集合 = new Set(提及列表)
    let 当前注解 = new Map<命题提及, 提及注解容器<扩展注解>>()
    for (let [提及, 容器] of this.提及注解) {
      if (提及集合.has(提及) === false) throw new Error(`初始注解引用未知提及 ${提及.key}`)
      当前注解.set(提及, { ...容器 })
    }
    let 切片输入 = new Map<命题提及, 提及注解容器<扩展注解>>()
    for (let 提及 of 提及列表) {
      let 容器 = 当前注解.get(提及)
      let 切片: 提及注解容器<扩展注解> = {}
      if (容器?.[节点.写入槽位] !== undefined) throw new Error(`提及 ${提及.key} 已有槽位 ${String(节点.写入槽位)}`)
      for (let 键 of 节点.读取槽位) {
        let 值 = 容器?.[键]
        if (值 === undefined) throw new Error(`提及 ${提及.key} 缺少读取槽位 ${String(键)}`)
        this.复制槽位(this.拷贝注解(容器 ?? {}), 切片, 键)
      }
      切片输入.set(提及, 切片)
    }
    let 开始 = Date.now()
    let 产出 = await 节点.执行({ 语境: this.获得语境(), 内容: this.内容, 话语: this.话语, 已有注解: 切片输入 })
    for (let 提及 of 产出.keys()) {
      if (提及集合.has(提及) === false) throw new Error(`节点 ${节点.节点id} 返回未知提及 ${提及.key}`)
    }
    for (let 提及 of 提及列表) {
      let 值 = 产出.get(提及)
      if (值 === undefined) throw new Error(`节点 ${节点.节点id} 缺少提及 ${提及.key} 的产出`)
      let 容器: 提及注解容器<扩展注解> = 当前注解.get(提及) ?? {}
      容器[节点.写入槽位] = 值
      当前注解.set(提及, 容器)
    }
    选项?.节点完成回调?.({
      节点id: 节点.节点id,
      读取槽位: 节点.读取槽位.map(String),
      写入槽位: String(节点.写入槽位),
      耗时毫秒: Date.now() - 开始,
      提及槽位快照: 提及列表.map((提及) => ({
        提及key: 提及.key,
        命题key: 提及.命题.key,
        槽位值: this.序列化提及注解(当前注解.get(提及) ?? {}),
      })),
    })

    return new 形式化IR({ 语境: this.语境, 内容: this.内容, 话语: this.话语, 提及注解: 当前注解 })
  }
  public 导出快照(): unknown {
    return {
      模型版本: 2,
      语境: this.获得语境(),
      内容: this.内容.导出快照(),
      话语: this.话语.导出快照(),
      提及注解: this.话语
        .获得提及列表()
        .map((提及) => ({
          提及key: 提及.key,
          命题key: 提及.命题.key,
          注解: this.序列化提及注解(this.获得提及注解(提及)),
        })),
    }
  }
  private 复制槽位<K extends keyof 完整注解表<扩展注解>>(
    源: 提及注解容器<扩展注解>,
    目标: 提及注解容器<扩展注解>,
    键: K,
  ): void {
    let 值 = 源[键]
    if (值 === undefined) throw new Error(`缺少槽位 ${String(键)}`)
    目标[键] = 值
  }
  private 拷贝注解(容器: 提及注解容器<扩展注解>): 提及注解容器<扩展注解> {
    let 副本 = structuredClone(容器)
    if (容器.信息裁剪 !== undefined) 副本.信息裁剪 = { ...容器.信息裁剪, 省略题元列表: [...容器.信息裁剪.省略题元列表] }
    if (容器.词汇映射 !== undefined)
      副本.词汇映射 = { ...容器.词汇映射, 实体目标词表: new Map(容器.词汇映射.实体目标词表) }
    return 副本
  }
  private 序列化提及注解(容器: 提及注解容器<扩展注解>): unknown {
    return {
      ...容器,
      ...(容器.词汇映射 === undefined
        ? {}
        : {
            词汇映射: {
              谓词目标词: 容器.词汇映射.谓词目标词,
              实体目标词表: [...容器.词汇映射.实体目标词表].map(([实体, 目标词]) => ({ 实体key: 实体.key, 目标词 })),
            },
          }),
      ...(容器.信息裁剪 === undefined
        ? {}
        : { 信息裁剪: { ...容器.信息裁剪, 并入目标提及: 容器.信息裁剪.并入目标提及?.key ?? null } }),
    }
  }
}

import type { 内容模型, 话语实体, 题元角色 } from './content-model.js'
import type { 命题提及 } from './discourse-plan.js'
import type { 讲述计划, 话语单元 } from './narration-plan.js'
import type { 发声者表 } from './speaker.js'

export type { 原子命题, 命题算子, 时体状态, 话语实体, 题元角色 } from './content-model.js'

export type 语域注解 = Readonly<{
  语场话题: string
  权力差: number
  社交距离: number
  语式媒介: '即时对话' | '短评吐槽' | '正式长文' | '独白'
}>

export type 信息裁剪注解 = Readonly<{
  保留该提及: boolean
  省略题元列表: readonly 题元角色[]
  并入目标提及: 命题提及 | null
}>

export type 修辞扩展卫星 = Readonly<{
  扩展类型: '详述细化' | '心理推演' | '背景补全' | '现场环境' | '让步考量'
  扩展方向: string
}>

export type 修辞扩展注解 = Readonly<{ 核心性: '主干核心' | '辅助支撑'; 卫星列表: readonly 修辞扩展卫星[] }>

export type 信息结构注解 = Readonly<{
  焦点类型: '平铺信息焦点' | '对比纠偏焦点'
  预设依据: string | null
  信息包装: '新信息引入' | '已知承接' | '主题推进'
}>

export type 言语行为注解 =
  | Readonly<{ 行为: '断言'; 确定度: number }>
  | Readonly<{ 行为: '质问'; 针对题元: 题元角色; 挑衅度: number }>
  | Readonly<{ 行为: '祈使'; 强迫度: number }>
  | Readonly<{ 行为: '感叹'; 情绪极性: '正面' | '负面' | '惊讶' }>
  | Readonly<{ 行为: '反讽'; 字面反转: true }>

export type 礼貌策略注解 = Readonly<{
  面子威胁度: '低' | '中' | '高'
  策略: '直接无缓冲' | '正礼貌拉近' | '负礼貌退让' | '隐晦暗示'
}>

export type 评价策略注解 = Readonly<{
  态度类型: '无显性评价' | '情感' | '评判' | '鉴赏'
  介入方式: '独白断言' | '留白试探' | '自我改口'
  级差力度: '低' | '中' | '高'
  修饰方式: '零修饰白描' | '动词内化方式' | '具象感官修饰'
  目标修饰词: string | null
}>

export type 词汇映射注解 = Readonly<{ 谓词目标词: string | null; 实体目标词表: ReadonlyMap<话语实体, string> }>

export type 韵律封装注解 = Readonly<{
  语调单位数: number
  边界调型: '延续调' | '终结调'
  音步策略: '双音节偶步对称' | '自然均衡音步' | '参差口语音步'
  句尾助词: string | null
  目标字数区间: readonly [number, number]
  结尾标点: '。' | '，' | '.' | '？' | '！' | '……' | ''
}>

export type 话轮注解 = Readonly<{
  话轮分配: '当前说话人指定下一位' | '下一位自选' | '当前说话人继续'
  衔接: '紧接' | '停顿后接' | '抢话打断'
  相邻对位置: '前件' | '后件' | '不成对'
  相邻对类型: '问候-回应' | '提问-回答' | '请求-应允或拒绝' | '提议-接受或拒绝' | '评价-赞同或反对' | '告知-确认' | null
  回应单元: 话语单元 | null
  应答倾向: '优先应答' | '非优先应答' | null
}>

export type 言语呈现注解 = Readonly<{
  呈现方式: '叙述者概述' | '叙述者转述言语行为' | '间接引语' | '自由间接引语' | '直接引语' | '自由直接引语'
}>

/** 把话轮注解中的单元引用换成 key，供提示词与快照使用。 */
export function 序列化话轮注解(注解: 话轮注解): Record<string, unknown> {
  return { ...注解, 回应单元: 注解.回应单元?.key ?? null }
}

/**
 * 写作中间表示分三层：世界层（内容）、讲述层（讲述计划）与表达层（各理论的标注）。
 * 除任务摘要与发声者外，每一层都由某个理论写入；表达层标注挂在命题提及或话语单元上，各理论只写自己的那一格。
 */
export type 写作IR = Readonly<{
  任务摘要: string
  发声者: 发声者表
  内容?: 内容模型 | undefined
  讲述?: 讲述计划 | undefined
  语域?: ReadonlyMap<string, 语域注解> | undefined
  话轮?: ReadonlyMap<话语单元, 话轮注解> | undefined
  言语呈现?: ReadonlyMap<话语单元, 言语呈现注解> | undefined
  礼貌策略?: ReadonlyMap<命题提及, 礼貌策略注解> | undefined
  言语行为?: ReadonlyMap<命题提及, 言语行为注解> | undefined
  评价策略?: ReadonlyMap<命题提及, 评价策略注解> | undefined
  信息裁剪?: ReadonlyMap<命题提及, 信息裁剪注解> | undefined
  修辞扩展?: ReadonlyMap<命题提及, 修辞扩展注解> | undefined
  信息结构?: ReadonlyMap<命题提及, 信息结构注解> | undefined
  词汇映射?: ReadonlyMap<命题提及, 词汇映射注解> | undefined
  韵律封装?: ReadonlyMap<命题提及, 韵律封装注解> | undefined
}>

export type 写作IR槽位 = Exclude<keyof 写作IR, '任务摘要' | '发声者'>
export type 写作IR增量 = Partial<Pick<写作IR, 写作IR槽位>>

/** 中间表示的三层，按由内到外排列：世界层说发生了什么，讲述层说谁按什么顺序讲，表达层说每句话怎么说。 */
export let 写作层列表 = ['世界', '讲述', '表达'] as const
export type 写作层 = (typeof 写作层列表)[number]

/** 每个槽位所属的层；理论的层由它写入的槽位决定。 */
export let 槽位所属层: Readonly<Record<写作IR槽位, 写作层>> = {
  内容: '世界',
  讲述: '讲述',
  语域: '表达',
  话轮: '表达',
  言语呈现: '表达',
  礼貌策略: '表达',
  言语行为: '表达',
  评价策略: '表达',
  信息裁剪: '表达',
  修辞扩展: '表达',
  信息结构: '表达',
  词汇映射: '表达',
  韵律封装: '表达',
}

/** 各层回答的问题，规划提示据此介绍中间表示。 */
export let 写作层说明: Readonly<Record<写作层, string>> = {
  世界: '被谈论的世界，有哪些人和物、发生了什么、处于什么状态、有哪些一般道理，以及它们的先后与因果。',
  讲述: '由谁、对谁、按什么顺序讲出来。场景切分为节拍，节拍由话语单元组成，每个话语单元属于一个发声者，记录听话人和所讲的命题。',
  表达: '每句话具体怎么说。各理论写下的标注，挂在发声者对、话语单元或其中的命题上。',
}

/** 层的先后序号，越靠外越大。 */
export function 获得层序号(层: 写作层): number {
  return 写作层列表.indexOf(层)
}

/**
 * 读取中间表示的一方：某一层的理论，或把中间表示写成正文的成文步骤。
 * 规划阶段给出的信息按读者分别可见，见各信息的可见范围。
 */
export type 中间表示读者 = 写作层 | '成文'

/**
 * 合并流水线各分支写下的产物。标注表按键取并集，同一键出现两次视为冲突；
 * 内容与讲述只能来自同一个对象。
 */
export function 合并写作IR(基础: 写作IR, 增量列表: readonly 写作IR增量[]): 写作IR {
  let 结果: Record<string, unknown> = { ...基础 }
  for (let 增量 of 增量列表) {
    for (let [槽位, 值] of Object.entries(增量)) {
      if (值 === undefined) continue
      let 已有 = 结果[槽位]
      if (已有 === undefined) {
        结果[槽位] = 值
      } else if (已有 instanceof Map && 值 instanceof Map) {
        if (已有 === 值) continue
        let 合并 = new Map(已有)
        for (let [键, 注解] of 值) {
          if (合并.has(键) && 合并.get(键) !== 注解) throw new Error(`「${槽位}」的同一位置被写入两次`)
          合并.set(键, 注解)
        }
        结果[槽位] = 合并
      } else if (已有 !== 值) {
        throw new Error(`「${槽位}」被两个节点分别写入`)
      }
    }
  }
  return 结果 as 写作IR
}

/** 标注挂在命题提及上的槽位；修复阶段只有写这些槽位的理论能限定到部分节拍。 */
export let 提及标注槽位: ReadonlySet<写作IR槽位> = new Set<写作IR槽位>([
  '礼貌策略',
  '言语行为',
  '评价策略',
  '信息裁剪',
  '修辞扩展',
  '信息结构',
  '词汇映射',
  '韵律封装',
])

/** 修复阶段用：增量中的标注逐条替换基础中同一位置的标注，增量没写到的位置保持原样。 */
export function 覆盖写作IR(基础: 写作IR, 增量: 写作IR增量): 写作IR {
  let 结果: Record<string, unknown> = { ...基础 }
  for (let [槽位, 值] of Object.entries(增量)) {
    if (值 === undefined) continue
    let 已有 = 结果[槽位]
    结果[槽位] = 已有 instanceof Map && 值 instanceof Map ? new Map([...已有, ...值]) : 值
  }
  return 结果 as 写作IR
}

/** 导出中间表示的可序列化快照，供调试记录与结果复现使用。 */
export function 导出写作IR快照(ir: 写作IR): unknown {
  let 讲述 = ir.讲述
  let 提及列表 = 讲述?.获得提及列表() ?? []
  let 单元列表 = 讲述?.获得单元列表() ?? []
  return {
    模型版本: 6,
    任务摘要: ir.任务摘要,
    发声者: ir.发声者.导出快照(),
    内容: ir.内容?.导出快照() ?? null,
    讲述: 讲述?.导出快照() ?? null,
    语域: ir.语域 === undefined ? null : Object.fromEntries(ir.语域),
    单元注解: 单元列表.map((单元) => {
      let 话轮 = ir.话轮?.get(单元)
      return {
        单元key: 单元.key,
        话轮: 话轮 === undefined ? null : 序列化话轮注解(话轮),
        言语呈现: ir.言语呈现?.get(单元) ?? null,
      }
    }),
    提及注解: 提及列表.map((提及) => {
      let 裁剪 = ir.信息裁剪?.get(提及)
      let 词汇 = ir.词汇映射?.get(提及)
      return {
        提及key: 提及.key,
        命题key: 提及.命题.key,
        礼貌策略: ir.礼貌策略?.get(提及) ?? null,
        言语行为: ir.言语行为?.get(提及) ?? null,
        评价策略: ir.评价策略?.get(提及) ?? null,
        信息裁剪:
          裁剪 === undefined
            ? null
            : { ...裁剪, 省略题元列表: [...裁剪.省略题元列表], 并入目标提及: 裁剪.并入目标提及?.key ?? null },
        修辞扩展: ir.修辞扩展?.get(提及) ?? null,
        信息结构: ir.信息结构?.get(提及) ?? null,
        词汇映射:
          词汇 === undefined
            ? null
            : {
                谓词目标词: 词汇.谓词目标词,
                实体目标词表: [...词汇.实体目标词表].map(([实体, 目标词]) => ({ 实体key: 实体.key, 目标词 })),
              },
        韵律封装: ir.韵律封装?.get(提及) ?? null,
      }
    }),
  }
}

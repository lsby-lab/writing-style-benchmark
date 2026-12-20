import type { 内容模型, 话语实体, 题元角色 } from './content-model.js'
import type { 命题提及, 话语计划 } from './discourse-plan.js'

export type { 原子命题, 命题算子, 时体状态, 话语实体, 题元角色 } from './content-model.js'

export type 全局人设假设 = Readonly<{ 说话人: 话语实体; 听话人: 话语实体 }>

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
  结尾标点: '。' | '.' | '？' | '！' | '……' | ''
}>

export type 基础IR = Readonly<{
  原始任务: string
  提示任务: string
  题目类型: 'article' | 'rewrite' | 'dialogue'
  人设: 全局人设假设
}>

export type 可渲染IR = 基础IR &
  Readonly<{
    内容: 内容模型
    话语: 话语计划
    语域?: 语域注解 | undefined
    礼貌策略?: ReadonlyMap<命题提及, 礼貌策略注解> | undefined
    言语行为?: ReadonlyMap<命题提及, 言语行为注解> | undefined
    评价策略?: ReadonlyMap<命题提及, 评价策略注解> | undefined
    信息裁剪?: ReadonlyMap<命题提及, 信息裁剪注解> | undefined
    修辞扩展?: ReadonlyMap<命题提及, 修辞扩展注解> | undefined
    信息结构?: ReadonlyMap<命题提及, 信息结构注解> | undefined
    词汇映射?: ReadonlyMap<命题提及, 词汇映射注解> | undefined
    韵律封装?: ReadonlyMap<命题提及, 韵律封装注解> | undefined
  }>

export type 完整IR = 基础IR &
  Readonly<{
    内容: 内容模型
    语域: 语域注解
    话语: 话语计划
    礼貌策略: ReadonlyMap<命题提及, 礼貌策略注解>
    言语行为: ReadonlyMap<命题提及, 言语行为注解>
    评价策略: ReadonlyMap<命题提及, 评价策略注解>
    信息裁剪: ReadonlyMap<命题提及, 信息裁剪注解>
    修辞扩展: ReadonlyMap<命题提及, 修辞扩展注解>
    信息结构: ReadonlyMap<命题提及, 信息结构注解>
    词汇映射: ReadonlyMap<命题提及, 词汇映射注解>
    韵律封装: ReadonlyMap<命题提及, 韵律封装注解>
  }>

/**
 * 行多态叠加辅助：将理论产出的新增能力与现有中间表示不可变合并。
 * 使用 Omit<基础, keyof 新增> & 新增 以支持安全的中间字段更新与类型收窄。
 */
export function 叠加IR<基础 extends Record<string, unknown>, 新增 extends Record<string, unknown>>(
  当前IR: 基础,
  新增部分: 新增,
): Omit<基础, keyof 新增> & 新增 {
  return { ...当前IR, ...新增部分 } as Omit<基础, keyof 新增> & 新增
}

/** 导出完整IR的可序列化快照，供调试记录与结果复现使用。 */
export function 导出IR快照(ir: Partial<完整IR> & 基础IR): unknown {
  let 提及列表 = ir.话语?.获得提及列表() ?? []
  return {
    模型版本: 5,
    人设: structuredClone(ir.人设),
    语域: ir.语域 === undefined ? null : structuredClone(ir.语域),
    内容: ir.内容?.导出快照() ?? null,
    话语: ir.话语?.导出快照() ?? null,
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

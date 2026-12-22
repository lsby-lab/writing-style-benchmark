import { z } from 'zod'
import type { 内容模型, 话语实体, 题元角色 } from '../ir/content-model.js'
import type { 命题提及 } from '../ir/discourse-plan.js'
import type { 信息裁剪注解, 礼貌策略注解, 评价策略注解, 词汇映射注解, 语域注解 } from '../ir/ir.js'
import type { 讲述计划 } from '../ir/narration-plan.js'
import { 获得发声关系key, type 发声者 } from '../ir/speaker.js'
import {
  筛选限定节拍,
  要求产物,
  要求发声者对象,
  语言学理论,
  type 模型调用器,
  type 理论定义,
  type 理论说明书,
} from './type/theory-types.js'

export type 实体词替换项 = Readonly<{ 原概念: string; 目标词: string }>
export type 词汇映射决策项 = Readonly<{
  提及: 命题提及
  谓词目标词: string | null
  实体词替换: readonly 实体词替换项[]
}>

export type 词汇映射理论输入 = Readonly<{
  内容: 内容模型
  讲述: 讲述计划
  发声者: 发声者
  目标提及列表: readonly 命题提及[]
  语域?: ReadonlyMap<string, 语域注解> | undefined
  礼貌策略?: ReadonlyMap<命题提及, 礼貌策略注解> | undefined
  评价策略?: ReadonlyMap<命题提及, 评价策略注解> | undefined
  信息裁剪?: ReadonlyMap<命题提及, 信息裁剪注解> | undefined
}>
export type 词汇映射理论配置 = Readonly<{ 模型: 模型调用器; 参数: 词汇映射理论参数 }>
export type 词汇映射理论产出 = Readonly<{ 词汇映射: ReadonlyMap<命题提及, 词汇映射注解> }>

export let 词汇映射理论参数Schema = z
  .object({
    语域倾向: z.enum(['口语日常', '平实白话', '书面雅致', '专业冷静']).describe('选词的语域与口语化程度'),
    虚词密度倾向: z.enum(['极低', '偏低', '适中', '偏高']).describe('虚词与连接词的使用密度'),
  })
  .strict()

export type 词汇映射理论参数 = z.infer<typeof 词汇映射理论参数Schema>

export let 词汇映射决策Schema = z
  .object({
    提及决策: z
      .array(
        z
          .object({
            提及key: z.string().trim().min(1),
            谓词目标词: z.string().trim().min(1).nullable(),
            实体词替换: z.array(
              z.object({ 原概念: z.string().trim().min(1), 目标词: z.string().trim().min(1) }).strict(),
            ),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 【NLG 阶段包装（工程命名）】「词汇映射理论」为本项目自拟名称，对应经典 NLG 流水线中的词化（Lexicalization）阶段；
 * 注意：本模块与词汇功能语法（LFG）中的同名理论（Lexical Mapping Theory，研究论元到句法功能的映射）无关。
 * 内部封装语域、虚词密度参数及实体指代归属校验，对外结合上游语用约束，为一个发声者的提及产出不破坏指代链的词汇映射表。
 */
export class 词汇映射理论 extends 语言学理论<词汇映射理论输入, 词汇映射理论产出> {
  public static readonly 参数Schema = 词汇映射理论参数Schema
  public static readonly 说明书: 理论说明书 = {
    标识: '词汇映射',
    依据: 'NLG 流水线的词化（Lexicalization）阶段：在语义与指代固定的前提下为谓词和实体选择表层词汇',
    解决的问题: '发声者用什么样的词说出每条命题里的动作和人物事物，使选词贴合其语域、礼貌分寸与评价质感',
    适用情形: '发声者的用词有鲜明的口语化、书面化或专业化倾向，或需要以精准动词、特定称呼体现身份与态度',
    不必使用的情形: '发声者的用词无须特别控制，直接使用内容中的概念原型即可表达清楚',
    作用范围: '发声者',
    读取: '内容、讲述计划；有语域时读取该发声者与各听话人的语域；有礼貌时读取礼貌策略；有评价时读取评价策略；有信息裁剪时跳过已省略的提及与题元',
    写入: '词汇映射',
    硬依赖: ['叙事结构'],
    软依赖: ['语域', '礼貌', '评价', '信息裁剪'],
  }
  /** 依据结构化决策构造词汇映射表，批量校验只为目标提及决策、替换实体归属于当前命题且不重复。 */
  public static 从决策构造表(
    内容: 内容模型,
    目标提及列表: readonly 命题提及[],
    决策列表: readonly 词汇映射决策项[],
  ): ReadonlyMap<命题提及, 词汇映射注解> {
    let 目标集合 = new Set(目标提及列表)
    let 映射表 = new Map<命题提及, 词汇映射注解>()
    let 错误列表: string[] = []
    for (let 项 of 决策列表) {
      if (映射表.has(项.提及)) {
        错误列表.push(`重复的词汇映射决策：${项.提及.key}`)
        continue
      }
      if (目标集合.has(项.提及) === false) {
        错误列表.push(`提及 ${项.提及.key} 不属于本次需要决策的范围`)
        continue
      }
      let 论元实体 = Object.values(内容.获得命题语义(项.提及.命题).论元表)
      let 实体名称 = new Set(论元实体.map((实体) => 实体.概念原型))
      let 替换名称 = new Set<string>()
      let 有错 = false
      for (let 替换 of 项.实体词替换) {
        if (实体名称.has(替换.原概念) === false || 替换名称.has(替换.原概念)) {
          错误列表.push(
            `提及 ${项.提及.key} 有无效或重复的实体词替换「${替换.原概念}」，该命题有效概念原型为：[${[...实体名称].join('、')}]`,
          )
          有错 = true
        } else {
          替换名称.add(替换.原概念)
        }
      }
      if (有错) continue
      let 实体目标词表 = new Map<话语实体, string>()
      for (let 实体 of 论元实体) {
        let 替换 = 项.实体词替换.find((值) => 值.原概念 === 实体.概念原型)
        if (替换 !== undefined) 实体目标词表.set(实体, 替换.目标词)
      }
      映射表.set(项.提及, { 谓词目标词: 项.谓词目标词, 实体目标词表 })
    }
    for (let 提及 of 目标提及列表) {
      if (映射表.has(提及) === false && 错误列表.length === 0) {
        错误列表.push(`缺少提及 ${提及.key} 的词汇映射决策`)
      }
    }
    if (错误列表.length > 0) throw new Error(错误列表.join('\n'))
    return 映射表
  }
  public readonly 名称 = '词汇映射理论'
  private readonly 参数: 词汇映射理论参数
  private readonly 模型: 模型调用器

  public constructor(配置: 词汇映射理论配置) {
    super()
    this.参数 = 词汇映射理论参数Schema.parse(配置.参数)
    this.模型 = 配置.模型
  }

  public async 应用(ir: 词汇映射理论输入): Promise<词汇映射理论产出> {
    let 预计算决策: 词汇映射决策项[] = []
    let 上游约束: Array<Record<string, unknown>> = []
    for (let 提及 of ir.目标提及列表) {
      let 裁剪 = ir.信息裁剪?.get(提及)
      if (裁剪 !== undefined && 裁剪.保留该提及 === false) {
        预计算决策.push({ 提及, 谓词目标词: null, 实体词替换: [] })
        continue
      }
      let 已省略角色 = new Set(裁剪?.省略题元列表 ?? [])
      let 可替换实体 = (
        Object.entries(ir.内容.获得命题语义(提及.命题).论元表) as Array<[题元角色, 话语实体 | undefined]>
      ).flatMap(([角色, 实体]) =>
        实体 !== undefined && 已省略角色.has(角色) === false ? [{ 实体key: 实体.key, 概念原型: 实体.概念原型 }] : [],
      )
      let 听话人 = ir.讲述.获得提及所属单元(提及).听话人
      let 语域 = ir.语域?.get(获得发声关系key(ir.发声者.key, 听话人?.key ?? null))
      let 礼貌策略 = ir.礼貌策略?.get(提及)
      let 评价策略 = ir.评价策略?.get(提及)
      上游约束.push({
        提及key: 提及.key,
        听话人: 听话人?.名称 ?? '读者或观众',
        可替换实体,
        ...(语域 === undefined ? {} : { 语域 }),
        ...(礼貌策略 === undefined ? {} : { 礼貌策略 }),
        ...(评价策略 === undefined ? {} : { 评价策略 }),
      })
    }
    if (上游约束.length === 0) {
      return { 词汇映射: 词汇映射理论.从决策构造表(ir.内容, ir.目标提及列表, 预计算决策) }
    }
    let 语域指导 = `语域倾向为「${this.参数.语域倾向}」：选词贴合该语域风格，确保人称指代与谓词质感统一。`
    let 虚词指导 = `虚词密度倾向为「${this.参数.虚词密度倾向}」：${
      this.参数.虚词密度倾向 === '极低' || this.参数.虚词密度倾向 === '偏低'
        ? '尽量减少连接词与修饰性虚词，选词偏实词与动作词。'
        : this.参数.虚词密度倾向 === '偏高'
          ? '可自然选用带有语气、转折或口语节奏的助词与连接词。'
          : '保持正常的虚词与连接词比例。'
    }`
    let 提示 = [
      `发声者：${JSON.stringify(ir.发声者)}`,
      `词汇映射参数：${JSON.stringify(this.参数)}`,
      `内容：${JSON.stringify(ir.内容.导出快照())}`,
      `讲述计划：${JSON.stringify(ir.讲述.导出快照())}`,
      `待词化保留提及（只为这些提及决策）的上游约束：${JSON.stringify(上游约束)}`,
      语域指导,
      虚词指导,
      '【理论原理与工程适配说明】',
      '本模块对应经典 NLG 流水线中的「词化（Lexicalization）」阶段（与 LFG 句法映射理论无关）：在固定语义与指代关系的前提下，依据语域、礼貌缓冲、评价修饰与虚词密度参数，将抽象谓词与概念原型映射为贴合发声者身份与口吻的汉语表层词汇。已被信息裁剪省略的提及与题元已由系统自动过滤，无需处理。',
      '为每个待词化保留提及选择契合风格的谓词目标词（不替换可填 null）及实体词替换。原概念必须逐字等于该提及「可替换实体」中的「概念原型」（不要填实体key或自行改写）。',
      '当评价策略为「动词内化方式」时，优先选用本身承载动作质感与方式特征的精准动词，减少对外部副词的依赖。',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(词汇映射决策Schema))}`,
    ].join('\n')

    let 词汇映射 = await this.模型.调用JSON(
      `词汇映射决策（${ir.发声者.名称}）`,
      '你是词汇选择决策器，只输出待词化保留提及的词汇映射。',
      提示,
      词汇映射决策Schema.transform((响应) =>
        词汇映射理论.从决策构造表(ir.内容, ir.目标提及列表, [
          ...预计算决策,
          ...响应.提及决策.map(
            (项): 词汇映射决策项 => ({
              提及: ir.讲述.获得提及(项.提及key),
              谓词目标词: 项.谓词目标词,
              实体词替换: 项.实体词替换,
            }),
          ),
        ]),
      ),
    )
    return { 词汇映射 }
  }
}

export let 词汇映射理论定义: 理论定义<词汇映射理论参数> = {
  说明书: 词汇映射理论.说明书,
  参数Schema: 词汇映射理论参数Schema,
  执行: async ({ ir, 参数, 作用对象, 模型, 限定节拍 }) => {
    let 发声者key = 要求发声者对象(作用对象, '词汇映射')
    let 讲述 = 要求产物(ir.讲述, '词汇映射', '讲述')
    let 目标提及列表 = 筛选限定节拍(讲述.获得发声者提及列表(发声者key), 讲述, 限定节拍)
    if (目标提及列表.length === 0) return { 词汇映射: new Map() }
    let 产出 = await new 词汇映射理论({ 模型, 参数 }).应用({
      内容: 要求产物(ir.内容, '词汇映射', '内容'),
      讲述,
      发声者: ir.发声者.获得(发声者key),
      目标提及列表,
      语域: ir.语域,
      礼貌策略: ir.礼貌策略,
      评价策略: ir.评价策略,
      信息裁剪: ir.信息裁剪,
    })
    return { 词汇映射: 产出.词汇映射 }
  },
}

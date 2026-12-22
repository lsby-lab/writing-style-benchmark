import { z } from 'zod'
import type { 内容模型 } from '../ir/content-model.js'
import type { 命题提及 } from '../ir/discourse-plan.js'
import type { 信息裁剪注解, 修辞扩展卫星, 修辞扩展注解, 评价策略注解 } from '../ir/ir.js'
import type { 讲述计划 } from '../ir/narration-plan.js'
import type { 发声者 } from '../ir/speaker.js'
import {
  筛选限定节拍,
  要求产物,
  要求发声者对象,
  语言学理论,
  type 模型调用器,
  type 理论定义,
  type 理论说明书,
} from './type/theory-types.js'

export type 修辞扩展理论输入 = Readonly<{
  内容: 内容模型
  讲述: 讲述计划
  发声者: 发声者
  目标提及列表: readonly 命题提及[]
  信息裁剪?: ReadonlyMap<命题提及, 信息裁剪注解> | undefined
  评价策略?: ReadonlyMap<命题提及, 评价策略注解> | undefined
}>
export type 修辞扩展理论配置 = Readonly<{ 模型: 模型调用器; 参数: 修辞扩展理论参数 }>
export type 修辞扩展理论产出 = Readonly<{ 修辞扩展: ReadonlyMap<命题提及, 修辞扩展注解> }>
export type 修辞扩展决策项 = Readonly<{
  提及: 命题提及
  核心性: '主干核心' | '辅助支撑'
  卫星列表: readonly 修辞扩展卫星[]
}>

export let 修辞扩展卫星类型Schema = z.enum(['详述细化', '心理推演', '背景补全', '现场环境', '让步考量'])

export let 修辞扩展理论参数Schema = z
  .object({
    扩展强度: z.enum(['克制留白', '均衡展开', '细腻丰沛']).describe('围绕核心命题展开卫星细节的力度'),
    偏好扩展方向: z
      .enum(['心理推演为主', '现场感官为主', '逻辑因果为主', '均衡'])
      .describe('篇幅展开时优先选用的卫星类型偏好'),
    最大卫星数: z.number().int().min(1).max(5).describe('每条保留提及最多挂载的扩展卫星数'),
    允许卫星类型: z.array(修辞扩展卫星类型Schema).min(1).describe('允许使用的扩展卫星类型列表'),
  })
  .strict()

export type 修辞扩展理论参数 = z.infer<typeof 修辞扩展理论参数Schema>

export function 构造修辞扩展决策Schema(
  最大卫星数: number,
): z.ZodType<{
  提及决策: Array<{
    提及key: string
    核心性: '主干核心' | '辅助支撑'
    卫星列表: Array<{ 扩展类型: z.infer<typeof 修辞扩展卫星类型Schema>; 扩展方向: string }>
  }>
}> {
  return z
    .object({
      提及决策: z
        .array(
          z
            .object({
              提及key: z.string().trim().min(1),
              核心性: z.enum(['主干核心', '辅助支撑']),
              卫星列表: z
                .array(z.object({ 扩展类型: 修辞扩展卫星类型Schema, 扩展方向: z.string().trim().min(1) }).strict())
                .max(最大卫星数),
            })
            .strict(),
        )
        .min(1),
    })
    .strict()
}

/**
 * 【学术理论融合（工程命名）】理论内核基于 Mann & Thompson (1988) 修辞结构理论（RST）的核心—卫星结构，
 * 并结合 Halliday 系统功能语法的逻辑-语义扩展（详述/延伸/增强）；「修辞扩展理论」为本项目工程命名。
 * 对外为已保留的命题提及规划受控的展开方向，使篇幅扩展依托具体内容维度而非空洞修辞。
 */
export class 修辞扩展理论 extends 语言学理论<修辞扩展理论输入, 修辞扩展理论产出> {
  public static readonly 参数Schema = 修辞扩展理论参数Schema
  public static readonly 说明书: 理论说明书 = {
    标识: '修辞扩展',
    依据: 'Mann & Thompson (1988) 修辞结构理论的核心—卫星结构；结合 Halliday 系统功能语法的逻辑-语义扩展（详述/延伸/增强）',
    解决的问题: '一个发声者在说出某条命题时，围绕主干还多说哪些依附于它的内容（细节、理由、背景、环境、让步）',
    适用情形:
      '这个发声者说话习惯铺展，或节拍的目标字数多于命题直接说出来的长度，需要他在主干之外多说一些。各发声者分别规划：叙述者可以展开讲述与讲解，舞台说明可以展开场景与动作，人物只能展开自己会说出口的话',
    不必使用的情形: '目标字数与命题数量相当、文体要求简短直陈，或内容本身已足够撑起篇幅',
    作用范围: '发声者',
    读取: '内容、讲述计划与各节拍目标字数；有信息裁剪时跳过该发声者已被省略的提及；有评价时读取各提及的评价策略',
    写入: '修辞扩展',
    硬依赖: ['叙事结构'],
    软依赖: ['信息裁剪', '评价'],
  }
  /**
   * 依据结构化决策构造修辞扩展表，并守住两项领域不变量：
   * 1. 每条目标提及必须完整覆盖且不得重复，不得为目标以外的提及决策；
   * 2. 已被信息裁剪省略的提及不得挂载非空扩展卫星；没有信息裁剪注解的提及视为保留。
   */
  public static 从决策构造表(
    目标提及列表: readonly 命题提及[],
    信息裁剪: ReadonlyMap<命题提及, 信息裁剪注解> | undefined,
    决策列表: readonly 修辞扩展决策项[],
  ): ReadonlyMap<命题提及, 修辞扩展注解> {
    let 目标集合 = new Set(目标提及列表)
    let 扩展表 = new Map<命题提及, 修辞扩展注解>()
    for (let 项 of 决策列表) {
      if (扩展表.has(项.提及)) throw new Error(`重复的修辞扩展决策：${项.提及.key}`)
      if (目标集合.has(项.提及) === false) throw new Error(`提及 ${项.提及.key} 不属于本次需要决策的范围`)
      let 保留 = 信息裁剪?.get(项.提及)?.保留该提及 ?? true
      if (保留 === false && 项.卫星列表.length > 0) {
        throw new Error(`已省略的提及 ${项.提及.key} 不得挂载扩展卫星`)
      }
      扩展表.set(项.提及, { 核心性: 项.核心性, 卫星列表: 项.卫星列表.map((卫星) => ({ ...卫星 })) })
    }

    for (let 提及 of 目标提及列表) {
      if (扩展表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的修辞扩展决策`)
    }
    return 扩展表
  }
  public readonly 名称 = '修辞扩展理论'
  private readonly 参数: 修辞扩展理论参数
  private readonly 模型: 模型调用器

  public constructor(配置: 修辞扩展理论配置) {
    super()
    this.参数 = 修辞扩展理论参数Schema.parse(配置.参数)
    this.模型 = 配置.模型
  }

  public async 应用(ir: 修辞扩展理论输入): Promise<修辞扩展理论产出> {
    let 保留提及列表 = ir.目标提及列表.filter((提及) => ir.信息裁剪?.get(提及)?.保留该提及 !== false)
    if (保留提及列表.length === 0) return { 修辞扩展: new Map() }

    let 最大卫星数 = this.参数.最大卫星数
    let 决策Schema = 构造修辞扩展决策Schema(最大卫星数)
    let 允许集合 = new Set(this.参数.允许卫星类型)
    let 修辞扩展 = await this.模型.调用JSON(
      `修辞扩展决策（${ir.发声者.名称}）`,
      '你是基于修辞结构理论（RST）与系统功能语法扩展系统的语篇规划器，只输出待扩展保留提及的核心性与扩展卫星。',
      this.构造提示(ir, new Set(保留提及列表), 决策Schema, 最大卫星数),
      决策Schema.transform((数据) => {
        let 模型决策 = 数据.提及决策.map((项) => {
          for (let 卫星 of 项.卫星列表) {
            if (允许集合.has(卫星.扩展类型) === false) {
              throw new Error(`提及 ${项.提及key} 使用了不允许的卫星类型：${卫星.扩展类型}`)
            }
          }
          return { 提及: ir.讲述.获得提及(项.提及key), 核心性: 项.核心性, 卫星列表: 项.卫星列表 }
        })
        return 修辞扩展理论.从决策构造表(保留提及列表, ir.信息裁剪, 模型决策)
      }),
    )
    return { 修辞扩展 }
  }

  private 构造提示(
    ir: 修辞扩展理论输入,
    待决提及集合: ReadonlySet<命题提及>,
    决策Schema: z.ZodType<unknown>,
    最大卫星数: number,
  ): string {
    let 节拍列表 = ir.讲述
      .获得节拍列表()
      .map((节拍) => ({
        节拍key: 节拍.key,
        叙事功能: 节拍.叙事功能,
        目标字数: 节拍.片段.目标字数,
        本节拍全部话语: 节拍.单元列表.map((单元) => ({
          发声者: 单元.发声者.名称,
          命题: 单元.提及列表.map((提及) => ir.内容.获得命题语义(提及.命题)),
        })),
        待决策提及们: 节拍.单元列表
          .flatMap((单元) => 单元.提及列表)
          .filter((提及) => 待决提及集合.has(提及))
          .map((提及) => {
            let 评价策略 = ir.评价策略?.get(提及)
            return {
              提及key: 提及.key,
              语义: ir.内容.获得命题语义(提及.命题),
              ...(评价策略 === undefined ? {} : { 评价策略 }),
            }
          }),
      }))
      .filter((节拍) => 节拍.待决策提及们.length > 0)
    let 允许类型文本 = `允许使用的卫星类型：${this.参数.允许卫星类型.join('、')}。`
    let 强度指导 =
      this.参数.扩展强度 === '克制留白'
        ? '扩展强度为「克制留白」：只在最需要的地方展开，其余保持留白。'
        : this.参数.扩展强度 === '细腻丰沛'
          ? '扩展强度为「细腻丰沛」：从多个维度充分展开。'
          : '扩展强度为「均衡展开」：按节拍目标字数的需要适度展开。'
    let 方向指导 = `偏好扩展方向为「${this.参数.偏好扩展方向}」：优先选取契合该方向的卫星类型。`
    return [
      `发声者：${JSON.stringify(ir.发声者)}`,
      `修辞扩展参数：${JSON.stringify(this.参数)}`,
      `各节拍目标字数、本节拍全部话语与这个发声者的待决策提及（只为待决策提及决策；给出的评价策略是上游约束）：${JSON.stringify(节拍列表)}`,
      强度指导,
      方向指导,
      '【理论原理与工程适配说明】',
      '1. Mann & Thompson (1988) 修辞结构理论（RST）的核心思想是文本由「核心（Nucleus）」与「卫星（Satellite）」构成不对称依赖：核心承载主干信息，卫星依赖核心而存在（去掉卫星主干仍成立，去掉核心则卫星失去依附）；同时结合 Halliday 系统功能语法的逻辑-语义扩展（详述/延伸/增强）。',
      '2. 在这个发声者的命题提及之上规划局部扩展卫星，依托具体内容展开。节拍的目标字数由本节拍全部话语共同承担，对照它判断这个发声者哪里需要展开、展开多少。',
      '3. 卫星是这个发声者在主干之外多说的内容，由他用自己的口吻说出：叙述者可以讲述或讲解，舞台说明交代场景与动作；人物的卫星只能是这个人物在当时会说出口的话，人物不会说出口的动作、神态与心理活动不作为人物的卫星。',
      `依据 RST（核心 Nucleus + 卫星 Satellite）与 Halliday 逻辑-语义扩展（详述/延伸/增强），为需要达成节拍目标字数的保留提及规划 0～${最大卫星数} 个扩展卫星。`,
      '核心性区分「主干核心」与「辅助支撑」。卫星的展开方向应与所属发声者的口吻及其评价策略相符。',
      允许类型文本,
      '每条卫星的「扩展方向」写这个发声者要多说的具体内容本身，不写语气、神态或写法；不得虚构与原命题矛盾的独立主线事件。',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(决策Schema))}`,
    ].join('\n')
  }
}

export let 修辞扩展理论定义: 理论定义<修辞扩展理论参数> = {
  说明书: 修辞扩展理论.说明书,
  参数Schema: 修辞扩展理论参数Schema,
  执行: async ({ ir, 参数, 作用对象, 模型, 限定节拍 }) => {
    let 发声者key = 要求发声者对象(作用对象, '修辞扩展')
    let 讲述 = 要求产物(ir.讲述, '修辞扩展', '讲述')
    let 目标提及列表 = 筛选限定节拍(讲述.获得发声者提及列表(发声者key), 讲述, 限定节拍)
    if (目标提及列表.length === 0) return { 修辞扩展: new Map() }
    let 产出 = await new 修辞扩展理论({ 模型, 参数 }).应用({
      内容: 要求产物(ir.内容, '修辞扩展', '内容'),
      讲述,
      发声者: ir.发声者.获得(发声者key),
      目标提及列表,
      信息裁剪: ir.信息裁剪,
      评价策略: ir.评价策略,
    })
    return { 修辞扩展: 产出.修辞扩展 }
  },
}

import { z } from 'zod'
import type { 命题提及, 话语计划 } from '../ir/discourse-plan.js'
import type { 言语行为注解, 评价策略注解, 词汇映射注解, 韵律封装注解 } from '../ir/ir.js'
import { 语言学理论 } from './type/theory-types.js'

export type 韵律封装理论输入 = Readonly<{
  话语: 话语计划
  言语行为: ReadonlyMap<命题提及, 言语行为注解>
  评价策略: ReadonlyMap<命题提及, 评价策略注解>
  词汇映射: ReadonlyMap<命题提及, 词汇映射注解>
}>
export type 韵律封装理论产出 = Readonly<{ 韵律封装: ReadonlyMap<命题提及, 韵律封装注解> }>

export let 韵律封装理论参数Schema = z
  .object({
    句长倾向: z.enum(['极短碎句', '短句为主', '长短交错', '绵密长句']).describe('全篇单句长度分布倾向'),
    停顿节奏倾向: z
      .enum(['高频逗号急促', '短促句号利落', '反问感叹多', '波澜不惊'])
      .describe('句内停顿与句末标点节奏倾向'),
    典型句长区间: z.tuple([z.number().int().positive(), z.number().int().positive()]).describe('单句目标字数区间'),
    偏好结尾标点: z.enum(['。', '.', '？', '！', '……', '']).describe('非强情绪句子的默认结尾标点'),
    句首挂件: z.string().nullable().describe('默认句首挂件，无则为 null'),
    句尾助词: z.string().nullable().describe('默认句尾助词，无则为 null'),
    质问强制问号: z.boolean().describe('质问言语行为是否强制以「？」结尾'),
    高级差感叹强制感叹号: z.boolean().describe('高级差感叹是否强制以「！」结尾'),
  })
  .strict()

export type 韵律封装理论参数 = z.infer<typeof 韵律封装理论参数Schema>

/**
 * 【纯工程规则自创（借用术语命名）】「韵律封装理论」为本项目自创的规则模块，
 * 借用「韵律」一词指代书面语的句子长度节奏与标点节律，并不涉及语言学音系层面的声调、重音或音步计算。
 * 内部封装句长倾向、停顿节奏、目标字数区间与标点调和规则，对外同步计算每次提及的韵律封装注解。
 */
export class 韵律封装理论 extends 语言学理论<韵律封装理论输入, 韵律封装理论产出> {
  public static readonly 参数Schema = 韵律封装理论参数Schema
  public readonly 名称 = '韵律封装理论'
  private readonly 句长倾向: 韵律封装理论参数['句长倾向']
  private readonly 停顿节奏倾向: 韵律封装理论参数['停顿节奏倾向']
  private readonly 典型句长区间: readonly [number, number]
  private readonly 偏好结尾标点: 韵律封装注解['结尾标点']
  private readonly 句首挂件: string | null
  private readonly 句尾助词: string | null
  private readonly 质问强制问号: boolean
  private readonly 高级差感叹强制感叹号: boolean

  public constructor(配置: 韵律封装理论参数) {
    super()
    let 解析配置 = 韵律封装理论参数Schema.parse(配置)
    let [最小句长, 最大句长] = 解析配置.典型句长区间
    if (
      Number.isSafeInteger(最小句长) === false ||
      Number.isSafeInteger(最大句长) === false ||
      最小句长 < 1 ||
      最小句长 > 最大句长
    ) {
      throw new Error('典型句长区间无效')
    }
    this.句长倾向 = 解析配置.句长倾向
    this.停顿节奏倾向 = 解析配置.停顿节奏倾向
    this.典型句长区间 = [最小句长, 最大句长]
    this.偏好结尾标点 = 解析配置.偏好结尾标点
    this.句首挂件 = 解析配置.句首挂件
    this.句尾助词 = 解析配置.句尾助词
    this.质问强制问号 = 解析配置.质问强制问号
    this.高级差感叹强制感叹号 = 解析配置.高级差感叹强制感叹号
  }

  public 应用(ir: 韵律封装理论输入): 韵律封装理论产出 {
    let 结果 = new Map<命题提及, 韵律封装注解>()
    for (let 提及 of ir.话语.获得提及列表()) {
      let 行为 = ir.言语行为.get(提及)
      if (行为 === undefined) throw new Error(`缺少提及 ${提及.key} 的言语行为`)
      let 评价 = ir.评价策略.get(提及)
      if (评价 === undefined) throw new Error(`缺少提及 ${提及.key} 的评价策略`)
      let 词汇 = ir.词汇映射.get(提及)
      if (词汇 === undefined) throw new Error(`缺少提及 ${提及.key} 的词汇映射`)
      结果.set(提及, {
        句首挂件: this.句首挂件,
        句尾助词: this.句尾助词,
        目标字数区间: this.计算目标字数区间(),
        结尾标点: this.调和结尾标点(行为, 评价),
      })
    }
    return { 韵律封装: 结果 }
  }

  private 计算目标字数区间(): readonly [number, number] {
    let [最小, 最大] = this.典型句长区间
    if (this.句长倾向 === '极短碎句') return [Math.max(1, Math.min(最小, 4)), Math.min(最大, 12)]
    if (this.句长倾向 === '绵密长句') return [Math.max(最小, 15), Math.max(最大, 35)]
    return [最小, 最大]
  }

  private 调和结尾标点(言语行为: 言语行为注解, 评价: 评价策略注解): 韵律封装注解['结尾标点'] {
    if (this.质问强制问号 && 言语行为.行为 === '质问') return '？'
    if (this.高级差感叹强制感叹号 && 言语行为.行为 === '感叹' && 评价.级差力度 === '高') return '！'
    if (this.停顿节奏倾向 === '反问感叹多' && 言语行为.行为 === '感叹' && 评价.级差力度 === '中') return '！'
    if (this.停顿节奏倾向 === '短促句号利落' && 言语行为.行为 === '断言') return '。'
    return this.偏好结尾标点
  }
}

import type { 命题提及, 话语计划 } from '../ir/discourse-plan.js'
import type { 言语行为注解, 评价策略注解, 词汇映射注解, 韵律封装注解 } from '../ir/ir.js'
import { 语言学理论 } from './theory-types.js'

export type 韵律封装理论输入 = Readonly<{
  话语: 话语计划
  言语行为: ReadonlyMap<命题提及, 言语行为注解>
  评价策略: ReadonlyMap<命题提及, 评价策略注解>
  词汇映射: ReadonlyMap<命题提及, 词汇映射注解>
}>
export type 韵律封装理论配置 = Readonly<{
  典型句长区间: readonly [number, number]
  偏好结尾标点: 韵律封装注解['结尾标点']
}>
export type 韵律封装理论产出 = Readonly<{ 韵律封装: ReadonlyMap<命题提及, 韵律封装注解> }>

/**
 * 韵律封装理论用于控制单句目标字数区间与句末标点节律。
 * 它内部封装了经过构造期校验的典型句长区间与偏好结尾标点配置。
 * 对外能够依据上游言语行为与词汇映射结果同步计算每次提及的韵律封装注解。
 */
export class 韵律封装理论 extends 语言学理论<韵律封装理论输入, 韵律封装理论产出> {
  public readonly 名称 = '韵律封装理论'
  private readonly 典型句长区间: readonly [number, number]
  private readonly 偏好结尾标点: 韵律封装注解['结尾标点']

  public constructor(配置: 韵律封装理论配置) {
    super()
    let [最小句长, 最大句长] = 配置.典型句长区间
    if (
      Number.isSafeInteger(最小句长) === false ||
      Number.isSafeInteger(最大句长) === false ||
      最小句长 < 1 ||
      最小句长 > 最大句长
    ) {
      throw new Error('典型句长区间无效')
    }
    this.典型句长区间 = [最小句长, 最大句长]
    this.偏好结尾标点 = 配置.偏好结尾标点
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
        句首挂件: null,
        句尾助词: null,
        目标字数区间: [...this.典型句长区间],
        结尾标点: this.调和结尾标点(行为, 评价),
      })
    }
    return { 韵律封装: 结果 }
  }

  private 调和结尾标点(言语行为: 言语行为注解, 评价: 评价策略注解): 韵律封装注解['结尾标点'] {
    if (言语行为.行为 === '质问') return '？'
    if (言语行为.行为 === '感叹' && 评价.级差力度 === '高') return '！'
    return this.偏好结尾标点
  }
}

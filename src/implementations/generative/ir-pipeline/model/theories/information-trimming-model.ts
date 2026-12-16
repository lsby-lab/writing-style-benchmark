import type { 内容模型, 题元角色 } from '../domain/content-model.js'
import type { 命题提及, 话语计划 } from '../domain/discourse-plan.js'
import type { 信息裁剪注解 } from '../domain/ir.js'
import type { 通用注解节点 } from '../domain/pipeline.js'

export type 信息裁剪决策项 = {
  提及: 命题提及
  保留该提及: boolean
  省略题元列表: readonly 题元角色[]
  并入目标提及key: string | null
}

/**
 * 信息裁剪理论模型（Grice, 1975 *Logic and Conversation* 数量准则；Sperber & Wilson, 1986 关联理论）：
 * - 核心思想：自然表达遵循省力原则与关联最大化原则——在语境已充分提示或前文已提及的
 *   情况下，说话人会省略冗余论元（零形回指/承前省略），或将多条命题压缩合并为同一句，
 *   只保留对当前交际意图信息量最高的焦点成分。
 * - 本模型约束：维护每次提及的保留开关、省略题元集合与同片段并入目标，
 *   确保省略对象严格属于原命题论元且不重复，同时配合外层覆盖校验防止过度裁剪导致命题丢失。
 */
export class 信息裁剪理论模型 {
  private readonly 话语: 话语计划
  private readonly 裁剪表 = new Map<命题提及, 信息裁剪注解>()

  public constructor(内容: 内容模型, 话语: 话语计划, 决策列表: readonly 信息裁剪决策项[]) {
    this.话语 = 话语
    for (let 项 of 决策列表) {
      if (this.裁剪表.has(项.提及)) throw new Error(`重复的信息裁剪决策：${项.提及.key}`)
      let 论元表 = 内容.获得命题语义(项.提及.命题).论元表
      let 已省略 = new Set<题元角色>()
      for (let 角色 of 项.省略题元列表) {
        if (论元表[角色] === undefined || 已省略.has(角色)) {
          throw new Error(`提及 ${项.提及.key} 有无效或重复的省略题元`)
        }
        已省略.add(角色)
      }
      let 并入目标提及 = 项.并入目标提及key === null ? null : 话语.获得提及(项.并入目标提及key)
      this.裁剪表.set(项.提及, { 保留该提及: 项.保留该提及, 省略题元列表: [...项.省略题元列表], 并入目标提及 })
    }
    for (let 提及 of 话语.获得提及列表()) {
      if (this.裁剪表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的信息裁剪决策`)
    }
  }

  public 导出裁剪映射(): Map<命题提及, 信息裁剪注解> {
    return new Map(
      this.话语.获得提及列表().map((提及) => {
        let 裁剪 = this.裁剪表.get(提及)
        if (裁剪 === undefined) throw new Error(`缺少语用决策：${提及.key}`)
        return [提及, { ...裁剪, 省略题元列表: [...裁剪.省略题元列表] }]
      }),
    )
  }

  public 创建注解节点(): 通用注解节点 {
    return {
      节点id: '信息裁剪节点',
      读取槽位: ['言语行为'],
      写入槽位: '信息裁剪',
      执行: (): Map<命题提及, 信息裁剪注解> => this.导出裁剪映射(),
    }
  }
}

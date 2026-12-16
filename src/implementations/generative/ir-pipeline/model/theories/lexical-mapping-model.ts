import type { 内容模型, 话语实体 } from '../domain/content-model.js'
import type { 命题提及, 话语计划 } from '../domain/discourse-plan.js'
import type { 词汇映射注解 } from '../domain/ir.js'
import type { 通用注解节点 } from '../domain/pipeline.js'

export type 实体词替换项 = { 原概念: string; 目标词: string }
export type 词汇映射决策项 = { 提及: 命题提及; 谓词目标词: string | null; 实体词替换: readonly 实体词替换项[] }

/**
 * 词汇映射理论模型（Eduard H. Hovy, 1988 *Generating Natural Language Under Pragmatic Constraints*）：
 * - 核心思想：在 NLG 微规划阶段，词汇选择（Lexical Choice / Lexicalization）并非从语义概念到
 *   表层词的固定 1:1 查表，而是受说话人态度、社交距离、权力差与语体风格共同约束的语用决策。
 *   同一底层概念（如「母亲」「等待」）在不同交际语境下会映射为语域与感情色彩迥异的目标词。
 * - 本模型职责：依据语用决策将内容模型中的规范谓词与实体概念原型映射为具体表层词，
 *   并校验替换对象均归属于当前命题论元表且不重复映射，确保概念身份与指代链不断裂。
 */
export class 词汇映射理论模型 {
  private readonly 话语: 话语计划
  private readonly 映射表 = new Map<命题提及, 词汇映射注解>()

  public constructor(内容: 内容模型, 话语: 话语计划, 决策列表: readonly 词汇映射决策项[]) {
    this.话语 = 话语
    for (let 项 of 决策列表) {
      if (this.映射表.has(项.提及)) throw new Error(`重复的词汇映射决策：${项.提及.key}`)
      let 论元实体 = Object.values(内容.获得命题语义(项.提及.命题).论元表)
      let 实体名称 = new Set(论元实体.map((实体) => 实体.概念原型))
      let 替换名称 = new Set<string>()
      for (let 替换 of 项.实体词替换) {
        if (实体名称.has(替换.原概念) === false || 替换名称.has(替换.原概念)) {
          throw new Error(`提及 ${项.提及.key} 有无效或重复的实体词替换`)
        }
        替换名称.add(替换.原概念)
      }
      let 实体目标词表 = new Map<话语实体, string>()
      for (let 实体 of 论元实体) {
        let 替换 = 项.实体词替换.find((值) => 值.原概念 === 实体.概念原型)
        if (替换 !== undefined) 实体目标词表.set(实体, 替换.目标词)
      }
      this.映射表.set(项.提及, { 谓词目标词: 项.谓词目标词, 实体目标词表 })
    }
    for (let 提及 of 话语.获得提及列表()) {
      if (this.映射表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的词汇映射决策`)
    }
  }

  public 获得映射(提及: 命题提及): 词汇映射注解 {
    let 映射 = this.映射表.get(提及)
    if (映射 === undefined) throw new Error(`缺少语用决策：${提及.key}`)
    return { 谓词目标词: 映射.谓词目标词, 实体目标词表: new Map(映射.实体目标词表) }
  }

  public 创建注解节点(): 通用注解节点 {
    return {
      节点id: '词汇映射节点',
      读取槽位: ['信息裁剪'],
      写入槽位: '词汇映射',
      执行: (): Map<命题提及, 词汇映射注解> =>
        new Map(this.话语.获得提及列表().map((提及) => [提及, this.获得映射(提及)])),
    }
  }
}

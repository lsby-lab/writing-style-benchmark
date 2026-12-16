import type { 命题提及, 话语计划 } from '../domain/discourse-plan.js'
import type { 言语行为注解 } from '../domain/ir.js'
import type { 通用注解节点 } from '../domain/pipeline.js'

export type 言语行为类型 = 言语行为注解['行为']
export type 言语行为决策项 = { 提及: 命题提及; 言语行为: 言语行为类型; 情绪强度: number }

/**
 * 言语行为理论模型（Austin, 1962 *How to Do Things with Words*；Searle, 1969 *Speech Acts*）：
 * - 核心思想：说话不仅是传递命题真值，更是执行「以言行事之力」（Illocutionary Force）。
 *   同一底层命题可以承载截然不同的语力行为，从而决定句法语气、标点与修辞方向。
 * - 本模型抽象：将每次提及归入五类基本语力行为——「断言」（陈述事实与确定度）、
 *   「质问」（针对特定题元施压或反问）、「祈使」（要求听话人行动）、
 *   「感叹」（直接抒发极性情绪）与「反讽」（字面意义与交际意图反转），
 *   并校验语力强度参数落在标准化区间 [0, 1] 内。
 */
export class 言语行为理论模型 {
  private readonly 话语: 话语计划
  private readonly 行为表 = new Map<命题提及, 言语行为注解>()

  public constructor(话语: 话语计划, 决策列表: readonly 言语行为决策项[]) {
    this.话语 = 话语
    for (let 项 of 决策列表) {
      if (this.行为表.has(项.提及)) throw new Error(`重复的言语行为决策：${项.提及.key}`)
      if (Number.isFinite(项.情绪强度) === false || 项.情绪强度 < 0 || 项.情绪强度 > 1) {
        throw new Error(`提及 ${项.提及.key} 的情绪强度必须位于 [0, 1] 区间`)
      }
      this.行为表.set(项.提及, this.构造注解(项.言语行为, 项.情绪强度))
    }
    for (let 提及 of 话语.获得提及列表()) {
      if (this.行为表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的言语行为决策`)
    }
  }

  public 获得注解(提及: 命题提及): 言语行为注解 {
    let 注解 = this.行为表.get(提及)
    if (注解 === undefined) throw new Error(`缺少语用决策：${提及.key}`)
    return { ...注解 }
  }

  public 创建注解节点(): 通用注解节点 {
    return {
      节点id: '言语行为节点',
      读取槽位: ['礼貌策略'],
      写入槽位: '言语行为',
      执行: (): Map<命题提及, 言语行为注解> =>
        new Map(this.话语.获得提及列表().map((提及) => [提及, this.获得注解(提及)])),
    }
  }

  private 构造注解(行为: 言语行为类型, 情绪强度: number): 言语行为注解 {
    switch (行为) {
      case '断言':
        return { 行为: '断言', 确定度: 情绪强度 }
      case '质问':
        return { 行为: '质问', 针对题元: '施事', 挑衅度: 情绪强度 }
      case '祈使':
        return { 行为: '祈使', 强迫度: 情绪强度 }
      case '感叹':
        return { 行为: '感叹', 情绪极性: '正面' }
      case '反讽':
        return { 行为: '反讽', 字面反转: true }
    }
  }
}

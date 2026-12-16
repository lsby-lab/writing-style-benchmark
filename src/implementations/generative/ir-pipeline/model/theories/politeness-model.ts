import type { 命题提及, 话语计划 } from '../domain/discourse-plan.js'
import type { 礼貌策略注解 } from '../domain/ir.js'
import type { 通用注解节点 } from '../domain/pipeline.js'

export type 礼貌策略决策项 = { 提及: 命题提及; 面子威胁度: 礼貌策略注解['面子威胁度']; 策略: 礼貌策略注解['策略'] }

let 威胁度权重表: Record<礼貌策略注解['面子威胁度'], number> = { 低: 0.2, 中: 0.5, 高: 0.85 }

/**
 * 礼貌策略理论模型（Brown & Levinson, 1987 *Politeness: Some Universals in Language Usage*）：
 * - 核心思想：任何交际行为都可能构成面子威胁行为（FTA），说话人需依据交际双方的
 *   社交距离 D(S, H)、权力差 P(H, S) 与行为内在威胁度 R_x 评估总体面子负担度
 *   W_x = D(S, H) + |P(H, S)| + R_x，进而选择相应的礼貌补偿策略。
 * - 策略谱系：从低缓冲到高缓冲依次对应「直接无缓冲」「正礼貌拉近（强调亲近/共情）」
 *   「负礼貌退让（避免强加/留有余地）」「隐晦暗示（间接传达）」以及特定人设下的「嘴硬缓冲」。
 */
export class 礼貌策略理论模型 {
  /** 计算理论面子负担度 W_x = D + |P| + R_x，供跨理论调和时衡量缓冲强度需求。 */
  public static 计算面子负担度(权力差: number, 社交距离: number, 面子威胁度: 礼貌策略注解['面子威胁度']): number {
    if (Number.isFinite(权力差) === false || Number.isFinite(社交距离) === false) {
      throw new Error('权力差与社交距离必须为有限数值')
    }
    return 社交距离 + Math.abs(权力差) + 威胁度权重表[面子威胁度]
  }
  private readonly 话语: 话语计划
  private readonly 策略表 = new Map<命题提及, 礼貌策略注解>()

  public constructor(话语: 话语计划, 决策列表: readonly 礼貌策略决策项[]) {
    this.话语 = 话语
    for (let 项 of 决策列表) {
      if (this.策略表.has(项.提及)) throw new Error(`重复的礼貌策略决策：${项.提及.key}`)
      this.策略表.set(项.提及, { 面子威胁度: 项.面子威胁度, 策略: 项.策略 })
    }
    for (let 提及 of 话语.获得提及列表()) {
      if (this.策略表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的礼貌策略决策`)
    }
  }

  public 获得策略(提及: 命题提及): 礼貌策略注解 {
    let 策略 = this.策略表.get(提及)
    if (策略 === undefined) throw new Error(`缺少语用决策：${提及.key}`)
    return { ...策略 }
  }

  public 创建注解节点(): 通用注解节点 {
    return {
      节点id: '礼貌策略节点',
      读取槽位: [],
      写入槽位: '礼貌策略',
      执行: (): Map<命题提及, 礼貌策略注解> =>
        new Map(this.话语.获得提及列表().map((提及) => [提及, this.获得策略(提及)])),
    }
  }
}

import type { 命题提及, 话语计划 } from '../domain/discourse-plan.js'
import type { 言语行为注解, 韵律封装注解 } from '../domain/ir.js'
import type { 通用注解节点 } from '../domain/pipeline.js'

export type 韵律风格约束 = { 典型句长区间: readonly [number, number]; 偏好结尾标点: 韵律封装注解['结尾标点'] }

/**
 * 韵律封装理论模型（句法节律与语篇韵律包装）：
 * - 核心思想：文风不仅体现在选词与语义，也高度依赖句长分布、句首/句尾话语标记（Discourse Markers）
 *   与句末标点所构成的听觉节奏与停顿模式。长短句节奏决定了行文是干脆克制、舒缓绵长还是急促凌厉。
 * - 本模型职责：约束单句目标字数区间 [L_min, L_max]（正整数且下限不大于上限），
 *   并在注解流水线中读取上游「言语行为」与「词汇映射」槽位，调和最终句末标点与韵律挂件
 *   （例如将质问语力统一调和为问号「？」，以保持语力与表层标点的一致性）。
 */
export class 韵律封装理论模型 {
  private readonly 话语: 话语计划
  private readonly 典型句长区间: readonly [number, number]
  private readonly 偏好结尾标点: 韵律封装注解['结尾标点']

  public constructor(话语: 话语计划, 风格约束: 韵律风格约束) {
    let [最小句长, 最大句长] = 风格约束.典型句长区间
    if (
      Number.isSafeInteger(最小句长) === false ||
      Number.isSafeInteger(最大句长) === false ||
      最小句长 < 1 ||
      最小句长 > 最大句长
    ) {
      throw new Error('典型句长区间无效')
    }
    this.话语 = 话语
    this.典型句长区间 = [最小句长, 最大句长]
    this.偏好结尾标点 = 风格约束.偏好结尾标点
  }

  /** 根据语力行为与默认偏好调和句末标点（如质问行为强制使用问号）。 */
  public 调和结尾标点(言语行为: 言语行为注解 | undefined): 韵律封装注解['结尾标点'] {
    return 言语行为?.行为 === '质问' ? '？' : this.偏好结尾标点
  }

  public 创建注解节点(): 通用注解节点 {
    return {
      节点id: '韵律封装节点',
      读取槽位: ['言语行为', '词汇映射'],
      写入槽位: '韵律封装',
      执行: (输入): Map<命题提及, 韵律封装注解> =>
        new Map(
          this.话语
            .获得提及列表()
            .map((提及) => [
              提及,
              {
                句首挂件: null,
                句尾助词: null,
                目标字数区间: [...this.典型句长区间],
                结尾标点: this.调和结尾标点(输入.已有注解.get(提及)?.言语行为),
              },
            ]),
        ),
    }
  }
}

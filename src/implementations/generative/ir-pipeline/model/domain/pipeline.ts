import type { 流水线节点轨迹 } from '../runtime/debug-types.js'
import type { 完整注解表, 形式化IR, 注解节点 } from './ir.js'

export type 通用注解节点<扩展注解 extends Record<string, unknown> = Record<never, never>> = {
  [K in keyof 完整注解表<扩展注解>]: 注解节点<扩展注解, keyof 完整注解表<扩展注解>, K>
}[keyof 完整注解表<扩展注解>]

export type 流水线执行选项 = { 节点完成回调?: (轨迹: 流水线节点轨迹) => void }

/**
 * 注解流水线是一组具有槽位依赖关系的表达节点。
 * 它在构造时拒绝重复写入和缺失依赖，并按既定顺序为作品完成注解。
 */
export class 注解流水线<扩展注解 extends Record<string, unknown> = Record<never, never>> {
  private readonly 节点列表: readonly 通用注解节点<扩展注解>[]
  public constructor(节点列表: readonly 通用注解节点<扩展注解>[]) {
    if (节点列表.length > 20) throw new Error(`流水线节点数过多（${节点列表.length} > 20）`)
    let 已产出槽位 = new Set<keyof 完整注解表<扩展注解>>()
    let 节点标识 = new Set<string>()
    for (let 节点 of 节点列表) {
      if (节点标识.has(节点.节点id)) throw new Error(`重复节点：${节点.节点id}`)
      节点标识.add(节点.节点id)
      for (let 依赖槽 of 节点.读取槽位) {
        if (已产出槽位.has(依赖槽) === false)
          throw new Error(`节点 ${节点.节点id} 依赖尚未产出的槽位 ${String(依赖槽)}`)
      }
      if (已产出槽位.has(节点.写入槽位)) throw new Error(`重复写入槽位：${String(节点.写入槽位)}`)
      已产出槽位.add(节点.写入槽位)
    }

    this.节点列表 = 节点列表.map((节点): 通用注解节点<扩展注解> => this.拷贝节点(节点))
  }

  private 拷贝节点<T extends 通用注解节点<扩展注解>>(节点: T): T {
    let 副本: T = { ...节点, 读取槽位: Object.freeze([...节点.读取槽位]) }
    Object.freeze(副本)
    return 副本
  }
  public async 执行(ir: 形式化IR<扩展注解>, 选项?: 流水线执行选项): Promise<形式化IR<扩展注解>> {
    let 当前 = ir
    for (let 节点 of this.节点列表) 当前 = await 当前.执行注解节点(节点, 选项)
    return 当前
  }
}

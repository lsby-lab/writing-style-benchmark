import { 深度相等 } from '../model/ir/json-merge.js'

/**
 * 根据节点集合与有向边构建传递闭包，同时检测是否存在循环依赖。
 */
export function 构建传递闭包<T>(
  节点们: readonly T[],
  边们: readonly (readonly [T, T])[],
  错误列表: string[],
  名称: string,
  描述节点: (节点: T) => string,
): Map<T, Set<T>> {
  let 闭包 = new Map<T, Set<T>>()
  for (let 节点 of 节点们) 闭包.set(节点, new Set())
  for (let [先, 后] of 边们) {
    闭包.get(先)?.add(后)
  }
  for (let 中间 of 节点们) {
    for (let 先 of 节点们) {
      let 后续 = 闭包.get(先)
      if (后续?.has(中间) === true) {
        for (let 后 of 闭包.get(中间) ?? []) 后续.add(后)
      }
    }
  }
  let 环上节点们 = 节点们.filter((节点) => 闭包.get(节点)?.has(节点) === true)
  if (环上节点们.length > 0) {
    错误列表.push(`${名称}存在循环依赖，涉及：${环上节点们.map(描述节点).join('、')}`)
  }
  return 闭包
}

export type 节点编号表<T> = Readonly<{
  编号到节点: ReadonlyMap<string, T>
  节点到编号: ReadonlyMap<T, string>
  全部编号: readonly string[]
  取编号: (节点: T) => string
}>

/**
 * 为任意对象数组分配带前缀的临时顺序编号，供与外部协议交互时使用。
 */
export function 建立编号表<T>(节点列表: readonly T[], 前缀: string): 节点编号表<T> {
  let 编号到节点 = new Map<string, T>()
  let 节点到编号 = new Map<T, string>()
  let 全部编号: string[] = []
  节点列表.forEach((节点, 下标) => {
    let 编号 = `${前缀}${String(下标 + 1)}`
    编号到节点.set(编号, 节点)
    节点到编号.set(节点, 编号)
    全部编号.push(编号)
  })
  let 取编号 = (节点: T): string => {
    let 编号 = 节点到编号.get(节点)
    if (编号 !== undefined) return 编号
    for (let [候选, 候选编号] of 节点到编号) {
      if (深度相等(候选, 节点)) {
        节点到编号.set(节点, 候选编号)
        return 候选编号
      }
    }
    throw new Error('节点不在当前编号表中')
  }
  return Object.freeze({ 编号到节点, 节点到编号, 全部编号: Object.freeze(全部编号), 取编号 })
}

/**
 * 说明一处引用填错在哪：实际填了什么、应填哪一类、有哪些可选值。
 * 供模型据此改正，因此须让它不看代码也能明白该怎么改。
 */
export function 描述无效引用(
  位置: string,
  填写值: string,
  应填类别: string,
  可选值: Iterable<string>,
  实际类别?: string | undefined,
): string {
  let 可选 = [...可选值]
  let 误填说明 = 实际类别 === undefined ? '' : `，它是${实际类别}`
  let 可选说明 = 可选.length === 0 ? '当前没有可选值' : `可选：${可选.join('、')}`
  return `${位置}填了「${填写值}」${误填说明}；这里只能填${应填类别}，${可选说明}`
}

import { 合并写作IR, 覆盖写作IR, type 写作IR, type 写作IR增量 } from '../ir/ir.js'
import { 模型校验失败 } from '../runtime/json-model-caller.js'
import { 获得理论层, type 模型调用器 } from '../theories/type/theory-types.js'
import type { 流水线图, 理论节点 } from './pipeline-graph.js'
import { 获得理论定义 } from './theory-registry.js'

export type 节点执行记录 = Readonly<{ 节点key: string; 理论: string; 耗时毫秒: number; 重做次数: number }>

/**
 * 按流水线图执行理论节点：每个节点等待全部父节点完成，读到的中间表示是起点中间表示，
 * 再用其全部祖先的产物逐条覆盖；彼此没有路径相连的节点同时执行。渲染节点不在这里执行。
 * 主流程的起点只有任务摘要与发声者；修复阶段的起点是已经完成的中间表示，节点产物替换其中同一位置的标注。
 *
 * 讲述顺序可能因世界层的时间关系而无解。叙事结构节点因此连续校验失败时，执行器带着失败原因重做它上游的内容节点，
 * 再重新执行叙事结构，次数用尽则报错。只依赖内容、不依赖叙事结构的并行节点不随之重做。
 */
export class 流水线执行器 {
  private readonly 图: 流水线图
  private readonly 模型: 模型调用器
  private readonly 内容最多重做: number
  private readonly 产物表 = new Map<string, 写作IR增量>()
  private readonly 记录列表: 节点执行记录[] = []

  public constructor(输入: { 图: 流水线图; 模型: 模型调用器; 内容最多重做: number }) {
    this.图 = 输入.图
    this.模型 = 输入.模型
    this.内容最多重做 = 输入.内容最多重做
  }

  /** 执行全部理论节点，返回起点中间表示被全部节点产物覆盖后的结果。 */
  public async 执行(起点: 写作IR): Promise<写作IR> {
    let 完成表 = new Map<string, Promise<void>>()
    let 启动 = (key: string): Promise<void> => {
      let 已有 = 完成表.get(key)
      if (已有 !== undefined) return 已有
      let 任务 = (async (): Promise<void> => {
        await Promise.all(this.图.获得父节点列表(key).map((父) => 启动(父.key)))
        let 节点 = this.图.获得节点(key)
        if (节点.类型 === '理论') await this.执行节点(节点, 起点)
      })()
      完成表.set(key, 任务)
      return 任务
    }
    let 全部节点 = this.图.获得拓扑序节点列表()
    await Promise.all(全部节点.map((节点) => 启动(节点.key)))
    return this.叠加产物(起点, new Set(全部节点.map((节点) => 节点.key)))
  }

  public 获得记录(): readonly 节点执行记录[] {
    return [...this.记录列表]
  }

  /** 节点看到起点与祖先产物叠加后的中间表示，发声者按节点理论所属的层投影。 */
  private 获得可见IR(节点: 理论节点, 起点: 写作IR): 写作IR {
    let ir = this.叠加产物(起点, this.图.获得祖先(节点.key))
    return { ...ir, 发声者: ir.发声者.投影(获得理论层(获得理论定义(节点.理论).说明书)) }
  }

  /** 合并指定节点的产物（同一位置被两个节点写入视为冲突），再覆盖到起点之上。 */
  private 叠加产物(起点: 写作IR, 节点集合: ReadonlySet<string>): 写作IR {
    let 祖先 = 节点集合
    let 增量列表 = this.图
      .获得拓扑序节点列表()
      .filter((节点) => 祖先.has(节点.key))
      .flatMap((节点) => {
        let 产物 = this.产物表.get(节点.key)
        return 产物 === undefined ? [] : [产物]
      })
    let 合并 = 合并写作IR({ 任务摘要: 起点.任务摘要, 发声者: 起点.发声者 }, 增量列表)
    return 覆盖写作IR(起点, 合并)
  }

  private async 执行节点(节点: 理论节点, 起点: 写作IR, 反馈?: string): Promise<void> {
    let 定义 = 获得理论定义(节点.理论)
    let 开始 = Date.now()
    let 重做次数 = 0
    for (;;) {
      try {
        let 产物 = await 定义.执行({
          ir: this.获得可见IR(节点, 起点),
          参数: 定义.参数Schema.parse(节点.参数),
          作用对象: 节点.作用对象,
          模型: this.模型,
          反馈,
          限定节拍: 节点.限定节拍 === null ? undefined : new Set(节点.限定节拍),
        })
        this.产物表.set(节点.key, 产物)
        this.记录列表.push({ 节点key: 节点.key, 理论: 节点.理论, 耗时毫秒: Date.now() - 开始, 重做次数 })
        return
      } catch (错误) {
        let 内容节点 = 节点.理论 === '叙事结构' ? this.查找祖先内容节点(节点.key) : null
        if (错误 instanceof 模型校验失败 === false || 内容节点 === null || 重做次数 >= this.内容最多重做) throw 错误
        重做次数++
        await this.执行节点(内容节点, 起点, 错误.原因)
      }
    }
  }

  private 查找祖先内容节点(key: string): 理论节点 | null {
    for (let 祖先 of this.图.获得祖先(key)) {
      let 节点 = this.图.获得节点(祖先)
      if (节点.类型 === '理论' && 节点.理论 === '内容') return 节点
    }
    return null
  }
}

import { IR写作实现, type IR写作基准配置 } from '../ir-workbench/index.js'

/**
 * 共享对话流水线对照组：
 * 完整执行 ir-pipeline 的所有语言学节点与校验闭环，
 * 但不再为每个节点单独新建对话，而是按拓扑序串行复用同一个连续对话上下文。
 */
export class 共享对话流水线实现 extends IR写作实现 {
  public override readonly 名称 = 'ir-pipeline-shared-chat'
  public override readonly 说明 = '对照组：完整执行 IR 流水线全部节点，但串行复用同一个连续对话上下文。'

  public constructor(配置: IR写作基准配置) {
    super({ ...配置, 选项: { ...配置.选项, 共享会话: true } })
  }
}

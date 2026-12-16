import type { z } from 'zod'
import { 批量语用决策Schema } from '../planning/pragmatic-schema.js'
import type { 风格参数配置 } from '../runtime/config.js'
import { 信息裁剪理论模型 } from '../theories/information-trimming-model.js'
import { 词汇映射理论模型 } from '../theories/lexical-mapping-model.js'
import { 礼貌策略理论模型 } from '../theories/politeness-model.js'
import { 韵律封装理论模型 } from '../theories/prosody-model.js'
import { 言语行为理论模型 } from '../theories/speech-act-model.js'
import type { 命题提及 } from './discourse-plan.js'
import { 形式化IR } from './ir.js'
import type { 通用注解节点 } from './pipeline.js'

type 语用决策数据 = z.infer<typeof 批量语用决策Schema>

/**
 * 语用方案是各独立语用理论模型的协调器。
 * 它将决策分发给礼貌策略、言语行为、信息裁剪、词汇映射与韵律封装模型，
 * 校验表达覆盖不变量，并在注解流水线中按顺序组合与调和各理论的产出。
 */
export class 语用方案 {
  private readonly 数据: 语用决策数据
  private readonly 礼貌模型: 礼貌策略理论模型
  private readonly 言语行为模型: 言语行为理论模型
  private readonly 信息裁剪模型: 信息裁剪理论模型
  private readonly 词汇映射模型: 词汇映射理论模型
  private readonly 韵律封装模型: 韵律封装理论模型

  public constructor(ir: 形式化IR, 输入: 语用决策数据, 风格: 风格参数配置) {
    this.数据 = 批量语用决策Schema.parse(输入)
    let 内容 = ir.获得内容()
    let 话语 = ir.获得话语()
    let 决策表 = new Map<命题提及, 语用决策数据['提及决策'][number]>()
    for (let 项 of this.数据.提及决策) {
      let 提及 = 话语.获得提及(项.提及key)
      if (决策表.has(提及)) throw new Error(`重复的语用决策：${项.提及key}`)
      决策表.set(提及, 项)
    }
    for (let 提及 of 话语.获得提及列表()) {
      if (决策表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的语用决策`)
    }

    let 决策项们 = [...决策表.entries()]
    this.礼貌模型 = new 礼貌策略理论模型(
      话语,
      决策项们.map(([提及, 项]) => ({ 提及, 面子威胁度: 项.面子威胁度, 策略: 项.礼貌策略 })),
    )
    this.言语行为模型 = new 言语行为理论模型(
      话语,
      决策项们.map(([提及, 项]) => ({ 提及, 言语行为: 项.言语行为, 情绪强度: 项.情绪强度 })),
    )
    this.信息裁剪模型 = new 信息裁剪理论模型(
      内容,
      话语,
      决策项们.map(([提及, 项]) => ({
        提及,
        保留该提及: 项.保留该提及,
        省略题元列表: 项.省略题元列表,
        并入目标提及key: 项.并入目标提及key,
      })),
    )
    this.词汇映射模型 = new 词汇映射理论模型(
      内容,
      话语,
      决策项们.map(([提及, 项]) => ({ 提及, 谓词目标词: 项.谓词目标词, 实体词替换: 项.实体词替换 })),
    )
    this.韵律封装模型 = new 韵律封装理论模型(话语, 风格)

    let 裁剪注解 = this.信息裁剪模型.导出裁剪映射()
    new 形式化IR({
      语境: ir.获得语境(),
      内容,
      话语,
      提及注解: new Map([...裁剪注解].map(([提及, 信息裁剪]) => [提及, { 信息裁剪 }])),
    }).校验表达覆盖()
  }

  public 导出快照(): 语用决策数据 {
    return structuredClone(this.数据)
  }

  /** 按理论依赖顺序组合五个独立理论模型的注解节点。 */
  public 创建注解节点(): 通用注解节点[] {
    return [
      this.礼貌模型.创建注解节点(),
      this.言语行为模型.创建注解节点(),
      this.信息裁剪模型.创建注解节点(),
      this.词汇映射模型.创建注解节点(),
      this.韵律封装模型.创建注解节点(),
    ]
  }
}

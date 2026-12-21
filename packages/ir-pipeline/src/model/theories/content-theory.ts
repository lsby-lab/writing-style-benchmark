import { z } from 'zod'
import { 内容模型 } from '../ir/content-model.js'
import { 内容传输Schema } from '../ir/content-schema.js'
import { 构造任务模式内容约束, type 题目类型 } from '../ir/ir-planner.js'
import { 语言学理论, type 模型调用器 } from './type/theory-types.js'

export type 内容理论输入 = Readonly<{ 提示任务: string; 题目类型?: 题目类型 | undefined }>
export type 内容理论配置 = Readonly<{ 模型: 模型调用器; 参数: 内容理论参数 }>
export type 内容理论产出 = Readonly<{ 内容: 内容模型 }>

export let 内容理论参数Schema = z
  .object({
    事件颗粒度: z.enum(['宏观概括', '均衡叙事', '微观细致']).describe('事件拆解的细密程度'),
    闲笔数量区间: z
      .tuple([z.number().int().nonnegative(), z.number().int().positive()])
      .nullable()
      .describe('现场感官闲笔的条数区间；为 null 时表示关闭现场闲笔'),
    转写去修辞: z.boolean().describe('rewrite 任务是否强制执行概念隐喻去修辞与字面化抽提'),
  })
  .strict()

export type 内容理论参数 = z.infer<typeof 内容理论参数Schema>

/**
 * 【NLG 阶段包装＋多理论融合（工程命名）】「内容构建理论」并非独立学术专名，
 * 而是将经典 NLG 流水线中的内容规划（Content Determination）阶段抽象为统一理论模块。
 * 内部融合了新戴维森事件语义（事件与论元结构）、时间区间拓扑，以及转写去修辞所用的概念隐喻理论（Lakoff & Johnson）。
 * 对外负责将写作任务转化为独立于讲述顺序的形式语义内容模型并校验实体、事件、命题与时间拓扑。
 */
export class 内容构建理论 extends 语言学理论<内容理论输入, 内容理论产出> {
  public static readonly 参数Schema = 内容理论参数Schema
  public readonly 名称 = '内容构建理论'
  private readonly 模型: 模型调用器
  private readonly 参数: 内容理论参数

  public constructor(配置: 内容理论配置) {
    super()
    this.模型 = 配置.模型
    this.参数 = 内容理论参数Schema.parse(配置.参数)
  }

  public async 应用(ir: 内容理论输入): Promise<内容理论产出> {
    let 内容 = await this.模型.调用JSON(
      '事件内容规划',
      '你是形式语义规划器。构思事件与状态，维护身份、命题含义和明确的时间先后。',
      this.构造提示(ir.提示任务, ir.题目类型),
      内容传输Schema.transform((数据) => new 内容模型(数据)),
    )
    return { 内容 }
  }

  private 构造提示(任务: string, 题目类型?: 'article' | 'rewrite' | 'dialogue'): string {
    let 颗粒度提示 =
      this.参数.事件颗粒度 === '宏观概括'
        ? '事件拆解保持「宏观概括」：聚合连续阶段动作，只保留关键节点事件。'
        : this.参数.事件颗粒度 === '微观细致'
          ? '事件拆解保持「微观细致」：将细微动作、停顿与状态变化分别独立建事件并连接先后。'
          : '事件拆解保持「均衡叙事」：按自然动作节拍划分事件粒度。'
    let 闲笔区间 = this.参数.闲笔数量区间
    let 转写去修辞 = this.参数.转写去修辞
    let 模式约束 = 构造任务模式内容约束(题目类型 ?? 'article', { 转写去修辞, 闲笔区间 })
    return [
      `写作任务：${任务}`,
      `内容构建参数：${JSON.stringify(this.参数)}`,
      '【理论原理与工程定位】本阶段对应经典 NLG 的「内容规划（Content Determination）」，融合新戴维森事件语义（原子事件+论元角色+外置算子）、时间区间拓扑，以及转写去修辞所用的概念隐喻理论（Lakoff & Johnson：剥离源域修辞包装，还原目标域字面义）。',
      颗粒度提示,
      '先构思完整的事件发展与具体内容，再拆解命题。命题列表是内容集合，讲述顺序将在话语计划中单独安排。',
      '实体、时间范围、事件和命题各自使用唯一 key。每个原子事件只保存一份核心发生（谓词和参与者论元），事件断言命题引用事件，不再重复填写事实。不同动作分别建事件，通过先后关系连接；复提继续引用原事件。',
      '核心发生必须完整表达所需人物、动作和处所，渲染只依据结构化事实展开。同一核心发生中每个题元角色最多出现一次，并列参与者合为一个实体或拆成多个事件。谓词填写正向动作，否定、可能、必然单独放入命题算子，避免在谓词与算子中重复否定。',
      '命题分为事件断言、时限状态和一般判断。事件断言只有事件key与算子；时限状态有语义和有效范围key；一般判断有语义和算子，无特定发生时间。',
      '时间范围越少越好：同一时期内的事件与状态共用一个范围，只用事件先后区分次序；仅当内容确实跨越不同时期时才新建范围。讲解原理、规律与常识时优先使用一般判断。',
      '时间范围表示共同时间背景。跨期持续状态须有覆盖其有效期间的范围，并显式填写范围包含关系。一般判断可在不同片段表达，不借助虚构时间范围放行。',
      '事件先后与范围先后只声明已确定的严格先后，形成无环关系；范围先后同时约束其中的事件。一次事情的不同描述共享事件身份。',
      '只在语义确实需要时使用否定、可能、必然算子，顺序由外到内。事件登记表明讨论对象，是否发生还要依据命题算子和提及时体表达。',
      '内容因果与条件只用于真实语义依赖。',
      ...模式约束,
      '反事实条件须有与事实相反的假设依据。',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(内容传输Schema))}`,
    ].join('\n')
  }
}

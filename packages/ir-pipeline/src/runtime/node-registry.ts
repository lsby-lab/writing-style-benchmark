import { z } from 'zod'
import type { 模型调用器, 流水线节点, 节点说明书 } from '../model/pipeline/pipeline-node.js'
import { 评价参数Schema, 评价策略节点 } from '../pipeline-node/appraisal-node.js'
import { 内容构建参数Schema, 内容构建节点 } from '../pipeline-node/content-node.js'
import { 直接行文参数Schema, 直接行文节点 } from '../pipeline-node/direct-writing-node.js'
import { 信息结构参数Schema, 信息结构节点 } from '../pipeline-node/information-structure-node.js'
import { 信息裁剪参数Schema, 信息裁剪节点 } from '../pipeline-node/information-trimming-node.js'
import { 词汇映射参数Schema, 词汇映射节点 } from '../pipeline-node/lexical-mapping-node.js'
import { 局部替换参数Schema, 局部替换节点 } from '../pipeline-node/local-replacement-node.js'
import { 叙事大纲参数Schema, 叙事大纲节点 } from '../pipeline-node/narrative-outline-node.js'
import { 礼貌策略参数Schema, 礼貌策略节点 } from '../pipeline-node/politeness-node.js'
import { 韵律参数Schema, 韵律封装节点 } from '../pipeline-node/prosody-node.js'
import { 语域参数Schema, 语域节点 } from '../pipeline-node/register-node.js'
import { 成文渲染参数Schema, 成文渲染节点 } from '../pipeline-node/render-node.js'
import { 修辞扩展参数Schema, 修辞扩展节点 } from '../pipeline-node/rhetorical-expansion-node.js'
import { 言语行为参数Schema, 言语行为节点 } from '../pipeline-node/speech-act-node.js'
import { 言语呈现参数Schema, 言语呈现节点 } from '../pipeline-node/speech-presentation-node.js'
import { 话轮参数Schema, 话轮节点 } from '../pipeline-node/turn-taking-node.js'
import { 话步规划参数Schema, 话步规划节点 } from '../pipeline-node/utterance-plan-node.js'

export type 节点登记项 = Readonly<{
  标识: string
  说明书: 节点说明书
  参数Schema: z.ZodType<unknown>
  构造: (模型: 模型调用器, 参数: unknown) => 流水线节点<unknown>
}>

let 占位模型: 模型调用器 = {
  调用JSON: async (): Promise<never> => {
    throw new Error('占位模型不可调用')
  },
}

function 登记<P>(
  参数Schema: z.ZodType<P>,
  构造: (模型: 模型调用器, 参数: unknown) => 流水线节点<P>,
  示例参数: P,
): 节点登记项 {
  let 示例节点 = 构造(占位模型, 示例参数)
  return Object.freeze({ 标识: 示例节点.获得说明书().标识, 说明书: 示例节点.获得说明书(), 参数Schema, 构造 })
}

/**
 * 节点注册表集中管理所有可用的流水线节点类型、说明书与实例化工厂。
 * 可以通过它导出供组图 AI 阅读的能力清单，并将规划 JSON 中的节点声明实例化为真正的流水线节点对象。
 */
export class 节点注册表 {
  private readonly 表: ReadonlyMap<string, 节点登记项>

  public constructor() {
    let 项列表: 节点登记项[] = [
      登记(内容构建参数Schema, (模型, 参数) => new 内容构建节点(模型, 参数), {
        约定发声者列表: [{ 名称: '叙述者', 类别: '叙述者' }],
        事件颗粒度: '均衡叙事',
        闲笔数量区间: null,
        转写去修辞: false,
      }),
      登记(叙事大纲参数Schema, (模型, 参数) => new 叙事大纲节点(模型, 参数), {
        叙事推进偏好: '线性顺叙',
        节拍切分倾向: '自然均衡',
        开场方式: '直入进展',
        评议方式: '不作评议',
      }),
      登记(话步规划参数Schema, (模型, 参数) => new 话步规划节点(模型, 参数), { 互动组织方式: '自然混合' }),
      登记(语域参数Schema, (_模型, 参数) => new 语域节点(参数), {
        说话方名称: '叙述者',
        听话方名称: null,
        权力差: 0,
        社交距离: 0.5,
        语式媒介: '正式长文',
      }),
      登记(话轮参数Schema, (模型, 参数) => new 话轮节点(模型, 参数), {
        衔接倾向: '紧接为主',
        应答倾向: '多为优先应答',
      }),
      登记(言语呈现参数Schema, (模型, 参数) => new 言语呈现节点(模型, 参数), {
        发声者名称: '人物',
        主要呈现方式: '直接引语',
        变化幅度: '始终如一',
      }),
      登记(修辞扩展参数Schema, (模型, 参数) => new 修辞扩展节点(模型, 参数), {
        发声者名称: '叙述者',
        扩展强度: '均衡展开',
        偏好扩展方向: '均衡',
        最大卫星数: 2,
        允许卫星类型: ['详述细化'],
      }),
      登记(信息裁剪参数Schema, (模型, 参数) => new 信息裁剪节点(模型, 参数), {
        发声者名称: '叙述者',
        省略倾向: '适度承前省略',
        句法合并倾向: '适度合并',
      }),
      登记(言语行为参数Schema, (模型, 参数) => new 言语行为节点(模型, 参数), {
        发声者名称: '叙述者',
        语力偏好: '陈述为主',
        情绪波动幅度: '克制平稳',
      }),
      登记(礼貌策略参数Schema, (模型, 参数) => new 礼貌策略节点(模型, 参数), {
        发声者名称: '叙述者',
        缓冲倾向: '适度顾全',
        面子威胁度权重: { 低: 0.2, 中: 0.5, 高: 1 },
      }),
      登记(评价参数Schema, (模型, 参数) => new 评价策略节点(模型, 参数), {
        发声者名称: '叙述者',
        默认介入倾向: '独白断言',
        修饰克制度: '动词内化为主',
        评价密度: '中',
      }),
      登记(韵律参数Schema, (模型, 参数) => new 韵律封装节点(模型, 参数), {
        发声者名称: '叙述者',
        句长倾向: '短句为主',
        停顿节奏倾向: '短促句号利落',
        音步偏好: '自然均衡音步',
        典型句长区间: [8, 18],
        语气助词补偿: '按需偶用',
      }),
      登记(信息结构参数Schema, (模型, 参数) => new 信息结构节点(模型, 参数), {
        发声者名称: '叙述者',
        焦点约束倾向: '严格预设许可',
      }),
      登记(词汇映射参数Schema, (模型, 参数) => new 词汇映射节点(模型, 参数), {
        发声者名称: '叙述者',
        语域倾向: '平实白话',
        虚词密度倾向: '适中',
      }),
      登记(成文渲染参数Schema, (模型, 参数) => new 成文渲染节点(模型, 参数), {
        输出标题: true,
        成品格式: '散文，自然分段',
        参照现有稿件: false,
      }),
      登记(局部替换参数Schema, (模型, 参数) => new 局部替换节点(模型, 参数), {}),
      登记(直接行文参数Schema, (模型, 参数) => new 直接行文节点(模型, 参数), {}),
    ]
    this.表 = new Map(项列表.map((项) => [项.标识, 项]))
  }

  public 获得全部登记项(): readonly 节点登记项[] {
    return Object.freeze([...this.表.values()])
  }

  public 构建节点(标识: string, 模型: 模型调用器, 参数: unknown): 流水线节点<unknown> {
    let 登记项 = this.表.get(标识)
    if (登记项 === undefined) throw new Error(`未知的流水线节点类型：${标识}`)
    return 登记项.构造(模型, 参数)
  }

  public 导出能力说明文本(): string {
    return this.获得全部登记项()
      .map((项) => {
        let 书 = 项.说明书
        let 输入 = 书.输入.形态 === '自然语言' ? '自然语言' : `中间表示(需要槽位: ${书.输入.槽位.join('、')})`
        let 输出 = 书.输出.形态 === '自然语言' ? '自然语言' : `中间表示(产出槽位: ${书.输出.槽位.join('、')})`
        return [
          `### ${书.标识}`,
          `- 理论依据：${书.依据}`,
          `- 解决的问题：${书.解决的问题}`,
          `- 适用情形：${书.适用情形}`,
          `- 输入：${输入}`,
          `- 输出：${输出}`,
          ...(书.改写结构 === true ? ['- 改写结构：是'] : []),
          ...(书.适用发声者类别 === undefined
            ? []
            : [`- 「发声者名称」只能填这些类别的发声者：${书.适用发声者类别.join('、')}`]),
          `- 参数协议：${JSON.stringify(z.toJSONSchema(项.参数Schema))}`,
        ].join('\n')
      })
      .join('\n\n')
  }
}

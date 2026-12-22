import { z } from 'zod'
import type { 内容模型 } from '../ir/content-model.js'
import type { 命题提及 } from '../ir/discourse-plan.js'
import { 序列化话轮注解, type 礼貌策略注解, type 话轮注解, type 语域注解 } from '../ir/ir.js'
import type { 讲述计划, 话语单元 } from '../ir/narration-plan.js'
import { 获得发声关系key, type 发声者 } from '../ir/speaker.js'
import {
  筛选限定节拍,
  要求产物,
  要求发声者对象,
  语言学理论,
  type 模型调用器,
  type 理论定义,
  type 理论说明书,
} from './type/theory-types.js'

export type 礼貌理论输入 = Readonly<{
  内容: 内容模型
  讲述: 讲述计划
  发声者: 发声者
  目标提及列表: readonly 命题提及[]
  语域?: ReadonlyMap<string, 语域注解> | undefined
  话轮?: ReadonlyMap<话语单元, 话轮注解> | undefined
}>
export type 礼貌理论配置 = Readonly<{ 模型: 模型调用器; 参数: 礼貌理论参数 }>
export type 礼貌理论产出 = Readonly<{ 礼貌策略: ReadonlyMap<命题提及, 礼貌策略注解> }>
export type 礼貌策略决策项 = Readonly<{
  提及: 命题提及
  面子威胁度: 礼貌策略注解['面子威胁度']
  策略: 礼貌策略注解['策略']
}>

export let 礼貌理论参数Schema = z
  .object({
    缓冲倾向: z.enum(['直白率真', '适度顾全', '委婉克制']).describe('面对潜在面子威胁时的总体缓冲偏好'),
    面子威胁度权重: z
      .object({ 低: z.number().min(0).max(2), 中: z.number().min(0).max(2), 高: z.number().min(0).max(2) })
      .strict()
      .describe('面子威胁度等级权重'),
  })
  .strict()

export type 礼貌理论参数 = z.infer<typeof 礼貌理论参数Schema>

export let 礼貌决策Schema = z
  .object({
    提及决策: z
      .array(
        z
          .object({
            提及key: z.string().trim().min(1),
            面子威胁度: z.enum(['低', '中', '高']),
            礼貌策略: z.enum(['直接无缓冲', '正礼貌拉近', '负礼貌退让', '隐晦暗示']),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 【学术理论】基于 Brown & Levinson (1978/1987) 的礼貌理论（Politeness Theory / 面子威胁理论）。
 * 直接对应其面子负担度公式（W_x = D + |P| + R_x，其中权力差在工程上取绝对值度量）与四类经典缓冲策略，
 * 内部封装缓冲倾向参数、模型调用器与负担度校验规则，为每次命题提及产出并校验礼貌策略注解。
 */
export class 礼貌策略理论 extends 语言学理论<礼貌理论输入, 礼貌理论产出> {
  public static readonly 参数Schema = 礼貌理论参数Schema
  public static readonly 说明书: 理论说明书 = {
    标识: '礼貌',
    依据: 'Brown & Levinson (1987) 面子与礼貌策略：面子威胁负担度 W = 社交距离 + 权力差 + 行为本身的威胁度',
    解决的问题: '每句话在可能冒犯、强加于听话人时，是直说、拉近关系、退让留余地，还是只作暗示',
    适用情形: '话语涉及请求、批评、拒绝、提醒、打扰等会触及听话人面子的内容，或发声者对人说话的分寸是其特点',
    不必使用的情形: '纯客观陈述、不涉及听话人的讲解，或舞台说明',
    作用范围: '发声者',
    读取: '内容、讲述计划；有语域时读取该发声者与各听话人的权力差和社交距离；有话轮时读取应答是否为非优先应答',
    写入: '礼貌策略',
    硬依赖: ['叙事结构'],
    软依赖: ['语域', '话轮'],
  }
  /** 计算理论面子负担度 W_x = D(S, H) + |P(H, S)| + R_x。 */
  public static 计算面子负担度(
    权力差: number,
    社交距离: number,
    面子威胁度: 礼貌策略注解['面子威胁度'],
    权重表: Record<礼貌策略注解['面子威胁度'], number>,
  ): number {
    if (Number.isFinite(权力差) === false || Number.isFinite(社交距离) === false) {
      throw new Error('权力差与社交距离必须为有限数值')
    }
    return 社交距离 + Math.abs(权力差) + 权重表[面子威胁度]
  }
  /** 依据结构化决策构造礼貌策略映射，严格校验无重复、无遗漏、无未知提及。 */
  public static 从决策构造表(
    目标提及列表: readonly 命题提及[],
    决策列表: readonly 礼貌策略决策项[],
  ): ReadonlyMap<命题提及, 礼貌策略注解> {
    let 目标集合 = new Set(目标提及列表)
    let 策略表 = new Map<命题提及, 礼貌策略注解>()
    for (let 项 of 决策列表) {
      if (策略表.has(项.提及)) throw new Error(`重复的礼貌策略决策：${项.提及.key}`)
      if (目标集合.has(项.提及) === false) throw new Error(`提及 ${项.提及.key} 不属于本次需要决策的范围`)
      策略表.set(项.提及, { 面子威胁度: 项.面子威胁度, 策略: 项.策略 })
    }
    for (let 提及 of 目标提及列表) {
      if (策略表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的礼貌策略决策`)
    }
    return 策略表
  }
  public readonly 名称 = '礼貌策略理论'
  private readonly 参数: 礼貌理论参数
  private readonly 模型: 模型调用器

  public constructor(配置: 礼貌理论配置) {
    super()
    this.参数 = 礼貌理论参数Schema.parse(配置.参数)
    this.模型 = 配置.模型
  }

  public async 应用(ir: 礼貌理论输入): Promise<礼貌理论产出> {
    let 权重表 = this.参数.面子威胁度权重
    let 计算参考 = (语域: 语域注解): Record<礼貌策略注解['面子威胁度'], number> => ({
      低: 礼貌策略理论.计算面子负担度(语域.权力差, 语域.社交距离, '低', 权重表),
      中: 礼貌策略理论.计算面子负担度(语域.权力差, 语域.社交距离, '中', 权重表),
      高: 礼貌策略理论.计算面子负担度(语域.权力差, 语域.社交距离, '高', 权重表),
    })
    let 缓冲指导 =
      this.参数.缓冲倾向 === '直白率真'
        ? '缓冲倾向为「直白率真」：优先选用「直接无缓冲」或轻度「正礼貌拉近」，仅在高面子负担时适度缓冲。'
        : this.参数.缓冲倾向 === '委婉克制'
          ? '缓冲倾向为「委婉克制」：面对中、高面子负担时优先选用「负礼貌退让」或「隐晦暗示」，尽量避免生硬直陈。'
          : '缓冲倾向为「适度顾全」：结合各档面子负担度 W_x，低威胁可直陈，中高威胁酌情采用正礼貌或负礼貌缓冲。'
    let 待决提及 = ir.目标提及列表.map((提及) => {
      let 单元 = ir.讲述.获得提及所属单元(提及)
      let 听话人 = 单元.听话人
      let 语域 = ir.语域?.get(获得发声关系key(ir.发声者.key, 听话人?.key ?? null))
      let 论元实体 = Object.values(ir.内容.获得命题语义(提及.命题).论元表)
      let 话轮 = ir.话轮?.get(单元)
      return {
        提及key: 提及.key,
        话语单元key: 单元.key,
        听话人: 听话人?.名称 ?? '读者或观众',
        涉及听话人: 听话人 !== null && 论元实体.some((实体) => 实体.key === 听话人.key),
        ...(语域 === undefined ? {} : { 语域, 面子负担度参考W_x: 计算参考(语域) }),
        ...(话轮 === undefined ? {} : { 话轮: 序列化话轮注解(话轮) }),
      }
    })
    let 提示 = [
      `发声者：${JSON.stringify(ir.发声者)}`,
      `礼貌策略参数：${JSON.stringify(this.参数)}`,
      `内容：${JSON.stringify(ir.内容.导出快照())}`,
      `讲述计划：${JSON.stringify(ir.讲述.导出快照())}`,
      `待决策提及（只为这些提及决策）：${JSON.stringify(待决提及)}`,
      缓冲指导,
      '【理论原理与工程适配说明】',
      '1. Brown & Levinson (1978/1987) 礼貌理论：交际双方都有「正面子」（渴望被认同、亲近与赞许）和「负面子」（渴望行动自由、不被强加与打扰）。某些言语行为会构成面子威胁（FTA），其负担度 W_x = D(S, H) + |P(H, S)| + R_x（其中 D 为社交距离，|P| 为本项目对权力差取绝对值简化的工程度量，R_x 为行为本身的绝对威胁度）。没有给出语域时，按讲述计划中的人物关系自行估计 D 与 P。',
      '2. 策略判别标准：「直接无缓冲」直白表达不绕弯（适用于低威胁或极熟稔/权威场景）；「正礼貌拉近」通过共情、赞同、拉近关系来顾及对方正面子；「负礼貌退让」通过委婉、致歉、留余地、避免强加来保护对方负面子（注意：负礼貌不是不礼貌，而是尊重对方自主权）；「隐晦暗示」不直接点破意图，留给听话人自行体会。',
      '3. 依据 Pomerantz (1984) 的优先结构，标为非优先应答的话（拒绝、反对等）通常伴随更多缓冲。',
      '依据上述理论，为每个待决策提及评估面子威胁度（低/中/高）与对应礼貌缓冲策略。',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(礼貌决策Schema))}`,
    ].join('\n')

    let 礼貌策略 = await this.模型.调用JSON(
      `礼貌策略决策（${ir.发声者.名称}）`,
      '你是礼貌策略语用决策器，只输出每次提及的礼貌策略。',
      提示,
      礼貌决策Schema.transform((响应) =>
        礼貌策略理论.从决策构造表(
          ir.目标提及列表,
          响应.提及决策.map(
            (项): 礼貌策略决策项 => ({
              提及: ir.讲述.获得提及(项.提及key),
              面子威胁度: 项.面子威胁度,
              策略: 项.礼貌策略,
            }),
          ),
        ),
      ),
    )
    return { 礼貌策略 }
  }
}

export let 礼貌理论定义: 理论定义<礼貌理论参数> = {
  说明书: 礼貌策略理论.说明书,
  参数Schema: 礼貌理论参数Schema,
  执行: async ({ ir, 参数, 作用对象, 模型, 限定节拍 }) => {
    let 发声者key = 要求发声者对象(作用对象, '礼貌')
    let 讲述 = 要求产物(ir.讲述, '礼貌', '讲述')
    let 目标提及列表 = 筛选限定节拍(讲述.获得发声者提及列表(发声者key), 讲述, 限定节拍)
    if (目标提及列表.length === 0) return { 礼貌策略: new Map() }
    let 产出 = await new 礼貌策略理论({ 模型, 参数 }).应用({
      内容: 要求产物(ir.内容, '礼貌', '内容'),
      讲述,
      发声者: ir.发声者.获得(发声者key),
      目标提及列表,
      语域: ir.语域,
      话轮: ir.话轮,
    })
    return { 礼貌策略: 产出.礼貌策略 }
  },
}

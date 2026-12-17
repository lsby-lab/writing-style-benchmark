import { z } from 'zod'
import type { 命题提及, 话语计划 } from '../ir/discourse-plan.js'
import type {
  信息结构注解,
  信息裁剪注解,
  修辞扩展注解,
  言语行为注解,
  评价策略注解,
  词汇映射注解,
  语域注解,
  韵律封装注解,
} from '../ir/ir.js'
import type { 人设参数配置 } from '../runtime/config.js'
import { 语言学理论, type 模型调用器 } from './type/theory-types.js'

export type 韵律封装理论输入 = Readonly<{
  语域: 语域注解
  话语: 话语计划
  言语行为: ReadonlyMap<命题提及, 言语行为注解>
  评价策略: ReadonlyMap<命题提及, 评价策略注解>
  信息裁剪: ReadonlyMap<命题提及, 信息裁剪注解>
  修辞扩展: ReadonlyMap<命题提及, 修辞扩展注解>
  信息结构: ReadonlyMap<命题提及, 信息结构注解>
  词汇映射: ReadonlyMap<命题提及, 词汇映射注解>
}>

export type 韵律封装理论配置 = Readonly<{ 人设: 人设参数配置; 模型: 模型调用器; 参数: 韵律封装理论参数 }>
export type 韵律封装理论产出 = Readonly<{ 韵律封装: ReadonlyMap<命题提及, 韵律封装注解> }>
export type 韵律封装决策项 = Readonly<{
  提及: 命题提及
  语调单位数: number
  边界调型: 韵律封装注解['边界调型']
  音步策略: 韵律封装注解['音步策略']
  句首挂件: string | null
  句尾助词: string | null
  目标字数区间: readonly [number, number]
  结尾标点: 韵律封装注解['结尾标点']
}>

export let 韵律封装理论参数Schema = z
  .object({
    句长倾向: z.enum(['极短碎句', '短句为主', '长短交错', '绵密长句']).describe('全篇单句长度分布倾向'),
    停顿节奏倾向: z
      .enum(['高频逗号急促', '短促句号利落', '反问感叹多', '波澜不惊'])
      .describe('句内停顿与句末标点节奏倾向'),
    典型句长区间: z.tuple([z.number().int().positive(), z.number().int().positive()]).describe('单句目标字数区间'),
    偏好结尾标点: z.enum(['。', '.', '？', '！', '……', '']).describe('非强情绪句子的默认结尾标点'),
    句首挂件: z.string().nullable().describe('默认句首挂件，无则为 null'),
    句尾助词: z.string().nullable().describe('默认句尾助词，无则为 null'),
    质问强制问号: z.boolean().describe('质问言语行为是否强制以「？」结尾'),
    高级差感叹强制感叹号: z.boolean().describe('高级差感叹是否强制以「！」结尾'),
  })
  .strict()

export type 韵律封装理论参数 = z.infer<typeof 韵律封装理论参数Schema>

let 韵律决策Schema = z
  .object({
    提及决策: z
      .array(
        z
          .object({
            提及key: z.string().trim().min(1),
            语调单位数: z.number().int().min(1).max(6),
            边界调型: z.enum(['延续调', '终结调']),
            音步策略: z.enum(['双音节偶步对称', '自然均衡音步', '参差口语音步']),
            句首挂件: z.string().trim().min(1).nullable(),
            句尾助词: z.string().trim().min(1).nullable(),
            目标字数区间: z.tuple([z.number().int().positive(), z.number().int().positive()]),
            结尾标点: z.enum(['。', '.', '？', '！', '……', '']),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 【学术理论融合＋工程适配】基于 Wallace Chafe (1988/1994) 的「隐性韵律与语调单位（Intonation Unit）」理论
 * 与冯胜利 (2000/2018) 的「汉语韵律句法学（Prosodic Syntax）」构建书面语节奏决策器：
 * 1. Chafe 理论将书面标点与分句视为默读时的认知呼吸边界，依据信息焦点与修辞扩展规划语调单位数与延续/终结调型；
 * 2. 冯胜利理论依据汉语双音节基本音步（[2]），在正式书面与口语体之间调控偶步对称、参差音步与句尾语气助词补偿；
 * 3. 工程适配上，通过轻量模型结合上下文词汇音节与语力做逐提及决策，并由静态不变量校验与硬标点规则收口。
 */
export class 韵律封装理论 extends 语言学理论<韵律封装理论输入, 韵律封装理论产出> {
  public static readonly 参数Schema = 韵律封装理论参数Schema

  /**
   * 依据模型结构化决策构造韵律封装映射，守住以下领域不变量：
   * 1. 话语计划中的每条提及必须完整覆盖且不得重复；
   * 2. 目标字数区间与语调单位数必须合法；
   * 3. 依据参数开关对质问/高级差感叹等强制标点契约执行确定性收口。
   */
  public static 从决策构造表(
    话语: 话语计划,
    言语行为表: ReadonlyMap<命题提及, 言语行为注解>,
    评价策略表: ReadonlyMap<命题提及, 评价策略注解>,
    参数: 韵律封装理论参数,
    决策列表: readonly 韵律封装决策项[],
  ): ReadonlyMap<命题提及, 韵律封装注解> {
    let 映射表 = new Map<命题提及, 韵律封装注解>()
    for (let 项 of 决策列表) {
      if (映射表.has(项.提及)) throw new Error(`重复的韵律封装决策：${项.提及.key}`)
      if (Number.isSafeInteger(项.语调单位数) === false || 项.语调单位数 < 1 || 项.语调单位数 > 6) {
        throw new Error(`提及 ${项.提及.key} 的语调单位数必须为 1～6 的整数`)
      }
      let [最小字数, 最大字数] = 项.目标字数区间
      if (
        Number.isSafeInteger(最小字数) === false ||
        Number.isSafeInteger(最大字数) === false ||
        最小字数 < 1 ||
        最小字数 > 最大字数
      ) {
        throw new Error(`提及 ${项.提及.key} 的目标字数区间无效`)
      }
      let 行为 = 言语行为表.get(项.提及)
      if (行为 === undefined) throw new Error(`缺少提及 ${项.提及.key} 的言语行为`)
      let 评价 = 评价策略表.get(项.提及)
      if (评价 === undefined) throw new Error(`缺少提及 ${项.提及.key} 的评价策略`)

      映射表.set(项.提及, {
        语调单位数: 项.语调单位数,
        边界调型: 项.边界调型,
        音步策略: 项.音步策略,
        句首挂件: 项.句首挂件,
        句尾助词: 项.句尾助词,
        目标字数区间: [最小字数, 最大字数],
        结尾标点: 韵律封装理论.调和结尾标点(参数, 行为, 评价, 项.结尾标点),
      })
    }
    for (let 提及 of 话语.获得提及列表()) {
      if (映射表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的韵律封装决策`)
    }
    return 映射表
  }

  private static 调和结尾标点(
    参数: 韵律封装理论参数,
    言语行为: 言语行为注解,
    评价: 评价策略注解,
    模型标点: 韵律封装注解['结尾标点'],
  ): 韵律封装注解['结尾标点'] {
    if (参数.质问强制问号 && 言语行为.行为 === '质问') return '？'
    if (参数.高级差感叹强制感叹号 && 言语行为.行为 === '感叹' && 评价.级差力度 === '高') return '！'
    if (参数.停顿节奏倾向 === '反问感叹多' && 言语行为.行为 === '感叹' && 评价.级差力度 === '中') return '！'
    if (参数.停顿节奏倾向 === '短促句号利落' && 言语行为.行为 === '断言') return '。'
    return 模型标点
  }

  public readonly 名称 = '韵律封装理论'
  private readonly 人设: 人设参数配置
  private readonly 参数: 韵律封装理论参数
  private readonly 模型: 模型调用器

  public constructor(配置: 韵律封装理论配置) {
    super()
    let 解析配置 = 韵律封装理论参数Schema.parse(配置.参数)
    let [最小句长, 最大句长] = 解析配置.典型句长区间
    if (
      Number.isSafeInteger(最小句长) === false ||
      Number.isSafeInteger(最大句长) === false ||
      最小句长 < 1 ||
      最小句长 > 最大句长
    ) {
      throw new Error('典型句长区间无效')
    }
    this.人设 = 配置.人设
    this.参数 = 解析配置
    this.模型 = 配置.模型
  }

  public async 应用(ir: 韵律封装理论输入): Promise<韵律封装理论产出> {
    let 上游摘要 = ir.话语.获得提及列表().map((提及) => {
      let 行为 = ir.言语行为.get(提及)
      if (行为 === undefined) throw new Error(`缺少提及 ${提及.key} 的言语行为`)
      let 评价 = ir.评价策略.get(提及)
      if (评价 === undefined) throw new Error(`缺少提及 ${提及.key} 的评价策略`)
      let 裁剪 = ir.信息裁剪.get(提及)
      if (裁剪 === undefined) throw new Error(`缺少提及 ${提及.key} 的信息裁剪`)
      let 扩展 = ir.修辞扩展.get(提及)
      if (扩展 === undefined) throw new Error(`缺少提及 ${提及.key} 的修辞扩展`)
      let 结构 = ir.信息结构.get(提及)
      if (结构 === undefined) throw new Error(`缺少提及 ${提及.key} 的信息结构`)
      let 词汇 = ir.词汇映射.get(提及)
      if (词汇 === undefined) throw new Error(`缺少提及 ${提及.key} 的词汇映射`)
      return {
        提及key: 提及.key,
        保留该提及: 裁剪.保留该提及,
        并入目标提及key: 裁剪.并入目标提及?.key ?? null,
        言语行为: 行为,
        评价策略: { 态度类型: 评价.态度类型, 介入方式: 评价.介入方式, 级差力度: 评价.级差力度 },
        信息结构: { 焦点类型: 结构.焦点类型, 信息包装: 结构.信息包装 },
        扩展卫星数: 扩展.卫星列表.length,
        谓词目标词: 词汇.谓词目标词,
        实体目标词: [...词汇.实体目标词表.values()],
      }
    })

    let 提示 = this.构造提示(ir.语域, ir.话语, 上游摘要)
    let 韵律封装 = await this.模型.调用JSON(
      '韵律封装决策',
      '你是融合 Chafe 隐性韵律理论与冯胜利汉语韵律句法学的书面语节奏规划器，只输出每条提及的韵律封装决策。',
      提示,
      韵律决策Schema.transform((响应) =>
        韵律封装理论.从决策构造表(
          ir.话语,
          ir.言语行为,
          ir.评价策略,
          this.参数,
          响应.提及决策.map(
            (项): 韵律封装决策项 => ({
              提及: ir.话语.获得提及(项.提及key),
              语调单位数: 项.语调单位数,
              边界调型: 项.边界调型,
              音步策略: 项.音步策略,
              句首挂件: 项.句首挂件,
              句尾助词: 项.句尾助词,
              目标字数区间: 项.目标字数区间,
              结尾标点: 项.结尾标点,
            }),
          ),
        ),
      ),
    )
    return { 韵律封装 }
  }

  private 构造提示(语域: 语域注解, 话语: 话语计划, 上游摘要: readonly Record<string, unknown>[]): string {
    return [
      `说话人人设：${JSON.stringify(this.人设)}`,
      `交际语域：${JSON.stringify(语域)}`,
      `韵律参数配置：${JSON.stringify(this.参数)}`,
      `话语计划摘要：${JSON.stringify(话语.导出快照())}`,
      `各提及上游决策与已选词汇：${JSON.stringify(上游摘要)}`,
      '【理论原理与工程映射说明】',
      '1. Wallace Chafe (1988/1994) 隐性韵律与语调单位（Intonation Unit, IU）理论：读者默读书面语时会生成内部听觉节奏，标点即 IU 的呼吸边界。受工作记忆限制，「新信息引入」或「对比纠偏焦点」通常独占 1 个紧凑 IU（短句收束）；挂载了多条修辞扩展卫星或「已知承接」的内容可拆分为多个 IU。「延续调」表示语义未完、句内以逗号/顿号/分号衔接；「终结调」表示意群收束、以终结标点收尾。',
      '2. 冯胜利 (2000/2018) 汉语韵律句法学：汉语天然基本音步为双音节（[2]）。正式书面长文与高社交距离倾向「双音节偶步对称」（如 2+2 齐整节律，句尾抑制语气助词）；口语日常或高情绪表达允许「参差口语音步」（1+2/2+1），并在单音节或轻短句尾通过「句尾助词」（如 啊/呢/吧/嘛，须贴合人设且仅在非正式语域或明确参数允许时使用）做音步补偿与语气缓冲；其余情况选「自然均衡音步」。',
      '3. 工程目标：基于上述理论将口语韵律映射为书面语的「语调单位数」「边界调型」「音步策略」「句首挂件」「句尾助词」「目标字数区间」（须贴合配置的典型句长区间与句长倾向）和「结尾标点」（非强制条件下可参考偏好结尾标点，并随语力与情绪微调）。若参数显式给定了句首挂件或句尾助词且当前语境适用，优先继承该配置。',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(韵律决策Schema))}`,
    ].join('\n')
  }
}

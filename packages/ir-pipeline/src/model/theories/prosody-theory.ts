import { z } from 'zod'
import type { 内容模型 } from '../ir/content-model.js'
import type { 命题提及 } from '../ir/discourse-plan.js'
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
import type { 讲述计划 } from '../ir/narration-plan.js'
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

export type 韵律封装理论输入 = Readonly<{
  内容: 内容模型
  讲述: 讲述计划
  发声者: 发声者
  目标提及列表: readonly 命题提及[]
  语域?: ReadonlyMap<string, 语域注解> | undefined
  言语行为?: ReadonlyMap<命题提及, 言语行为注解> | undefined
  评价策略?: ReadonlyMap<命题提及, 评价策略注解> | undefined
  信息裁剪?: ReadonlyMap<命题提及, 信息裁剪注解> | undefined
  修辞扩展?: ReadonlyMap<命题提及, 修辞扩展注解> | undefined
  信息结构?: ReadonlyMap<命题提及, 信息结构注解> | undefined
  词汇映射?: ReadonlyMap<命题提及, 词汇映射注解> | undefined
}>

export type 韵律封装理论配置 = Readonly<{ 模型: 模型调用器; 参数: 韵律封装理论参数 }>
export type 韵律封装理论产出 = Readonly<{ 韵律封装: ReadonlyMap<命题提及, 韵律封装注解> }>
export type 韵律封装决策项 = Readonly<{
  提及: 命题提及
  语调单位数: number
  边界调型: 韵律封装注解['边界调型']
  音步策略: 韵律封装注解['音步策略']
  句尾助词: string | null
  目标字数区间: readonly [number, number]
  结尾标点: 韵律封装注解['结尾标点']
}>

export let 韵律封装理论参数Schema = z
  .object({
    句长倾向: z.enum(['极短碎句', '短句为主', '长短交错', '绵密长句']).describe('Chafe 语调单位（IU）的认知容量倾向'),
    停顿节奏倾向: z
      .enum(['高频逗号急促', '短促句号利落', '反问感叹多', '波澜不惊'])
      .describe('Chafe 隐性韵律边界与调型节奏偏好'),
    音步偏好: z
      .enum(['双音节偶步对称', '自然均衡音步', '参差口语音步', '随语域自动'])
      .describe('冯胜利汉语韵律句法学中的基本音步配比偏好'),
    典型句长区间: z.tuple([z.number().int().positive(), z.number().int().positive()]).describe('单句目标字数基准区间'),
    语气助词补偿: z.enum(['禁用', '按需偶用', '口语常用']).describe('冯胜利句尾音步补偿的语气助词使用强度'),
  })
  .strict()

export type 韵律封装理论参数 = z.infer<typeof 韵律封装理论参数Schema>

export let 韵律决策Schema = z
  .object({
    提及决策: z
      .array(
        z
          .object({
            提及key: z.string().trim().min(1),
            语调单位数: z.number().int().min(1).max(6),
            边界调型: z.enum(['延续调', '终结调']),
            音步策略: z.enum(['双音节偶步对称', '自然均衡音步', '参差口语音步']),
            句尾助词: z.string().trim().min(1).nullable(),
            目标字数区间: z
              .tuple([z.number().int().positive(), z.number().int().positive()])
              .describe('主干这一句的字数区间；修辞扩展卫星另成句子，不计入这里'),
            结尾标点: z.enum(['。', '，', '.', '？', '！', '……', '']),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 【学术理论融合＋工程适配】基于 Wallace Chafe (1988/1994) 的「隐性韵律与语调单位（Intonation Unit）」理论
 * 与冯胜利 (2000/2018) 的「汉语韵律句法学（Prosodic Syntax）」构建书面语节奏决策器：
 * 1. 参数规范：由本模块自身管理 Chafe（IU 容量/边界调型/标点）与冯胜利（音步偏好/句尾助词）参数及标点强制契约；
 * 2. 灵魂决策：保留模型对单句字数区间、语调单位数、调型、音步策略、助词及自由标点的自主选择权；
 * 3. 不变量校验：静态构造方法确保目标提及覆盖完整，并按参数中的硬标点开关做收口。
 */
export class 韵律封装理论 extends 语言学理论<韵律封装理论输入, 韵律封装理论产出> {
  public static readonly 参数Schema = 韵律封装理论参数Schema
  public static readonly 说明书: 理论说明书 = {
    标识: '韵律',
    依据: 'Wallace Chafe (1988/1994) 隐性韵律与语调单位；冯胜利 (2000/2018) 汉语韵律句法学',
    解决的问题:
      '发声者的每条提及读起来分成几个语调单位、在哪里停顿收束、音步是否齐整、句子多长、用什么标点和句尾语气词',
    适用情形: '发声者的句子长短、停顿节奏、语气词或标点习惯是其说话特点，或需要控制整段文字的读感节奏',
    不必使用的情形: '对句长、停顿与标点没有特别要求，按一般书面习惯断句即可',
    作用范围: '发声者',
    读取: '内容、讲述计划；有语域时读取该发声者与各听话人的语域；有言语行为、评价、信息裁剪、修辞扩展、信息结构、词汇映射时读取各提及对应的标注，跳过已被裁剪省略的提及',
    写入: '韵律封装',
    硬依赖: ['叙事结构'],
    软依赖: ['语域', '言语行为', '评价', '信息裁剪', '修辞扩展', '信息结构', '词汇映射'],
  }

  /**
   * 依据模型结构化决策构造韵律封装映射，守住以下领域不变量：
   * 1. 每条目标提及必须完整覆盖且不得重复，不得为目标以外的提及决策；
   * 2. 目标字数区间与语调单位数必须合法；
   * 3. 「语气助词补偿」为禁用时不得填写句尾助词。
   */
  public static 从决策构造表(
    目标提及列表: readonly 命题提及[],
    参数: 韵律封装理论参数,
    决策列表: readonly 韵律封装决策项[],
  ): ReadonlyMap<命题提及, 韵律封装注解> {
    let 目标集合 = new Set(目标提及列表)
    let 映射表 = new Map<命题提及, 韵律封装注解>()
    for (let 项 of 决策列表) {
      if (映射表.has(项.提及)) throw new Error(`重复的韵律封装决策：${项.提及.key}`)
      if (目标集合.has(项.提及) === false) throw new Error(`提及 ${项.提及.key} 不属于本次需要决策的范围`)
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
      if (参数.语气助词补偿 === '禁用' && 项.句尾助词 !== null) {
        throw new Error(`提及 ${项.提及.key} 填写了句尾助词，但语气助词补偿为禁用，句尾助词须填 null`)
      }
      映射表.set(项.提及, {
        语调单位数: 项.语调单位数,
        边界调型: 项.边界调型,
        音步策略: 项.音步策略,
        句尾助词: 项.句尾助词,
        目标字数区间: [最小字数, 最大字数],
        结尾标点: 项.结尾标点,
      })
    }
    for (let 提及 of 目标提及列表) {
      if (映射表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的韵律封装决策`)
    }
    return 映射表
  }

  public readonly 名称 = '韵律封装理论'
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
    this.参数 = 解析配置
    this.模型 = 配置.模型
  }

  public async 应用(ir: 韵律封装理论输入): Promise<韵律封装理论产出> {
    let 保留提及列表 = ir.目标提及列表.filter((提及) => ir.信息裁剪?.get(提及)?.保留该提及 !== false)
    if (保留提及列表.length === 0) return { 韵律封装: new Map() }
    let 待决摘要 = 保留提及列表.map((提及) => {
      let 行为 = ir.言语行为?.get(提及)
      let 评价 = ir.评价策略?.get(提及)
      let 裁剪 = ir.信息裁剪?.get(提及)
      let 扩展 = ir.修辞扩展?.get(提及)
      let 结构 = ir.信息结构?.get(提及)
      let 词汇 = ir.词汇映射?.get(提及)
      let 听话人 = ir.讲述.获得提及所属单元(提及).听话人
      let 语域 = ir.语域?.get(获得发声关系key(ir.发声者.key, 听话人?.key ?? null))
      return {
        提及key: 提及.key,
        听话人: 听话人?.名称 ?? '读者或观众',
        语义: ir.内容.获得命题语义(提及.命题),
        ...(语域 === undefined ? {} : { 语域 }),
        ...(裁剪 === undefined ? {} : { 并入目标提及key: 裁剪.并入目标提及?.key ?? null }),
        ...(行为 === undefined ? {} : { 言语行为: 行为 }),
        ...(评价 === undefined
          ? {}
          : { 评价策略: { 态度类型: 评价.态度类型, 介入方式: 评价.介入方式, 级差力度: 评价.级差力度 } }),
        ...(结构 === undefined ? {} : { 信息结构: { 焦点类型: 结构.焦点类型, 信息包装: 结构.信息包装 } }),
        ...(扩展 === undefined ? {} : { 扩展卫星数: 扩展.卫星列表.length }),
        ...(词汇 === undefined ? {} : { 谓词目标词: 词汇.谓词目标词, 实体目标词: [...词汇.实体目标词表.values()] }),
      }
    })

    let 提示 = this.构造提示(ir.发声者, ir.讲述, 待决摘要)
    let 韵律封装 = await this.模型.调用JSON(
      `韵律封装决策（${ir.发声者.名称}）`,
      '你是融合 Chafe 隐性韵律理论与冯胜利汉语韵律句法学的书面语节奏规划器，只输出待决提及的韵律封装决策。',
      提示,
      韵律决策Schema.transform((响应) => {
        let 模型决策 = 响应.提及决策.map((项): 韵律封装决策项 => {
          let 提及 = ir.讲述.获得提及(项.提及key)
          return {
            提及,
            语调单位数: 项.语调单位数,
            边界调型: 项.边界调型,
            音步策略: 项.音步策略,
            句尾助词: 项.句尾助词,
            目标字数区间: 项.目标字数区间,
            结尾标点: 项.结尾标点,
          }
        })
        return 韵律封装理论.从决策构造表(保留提及列表, this.参数, 模型决策)
      }),
    )
    return { 韵律封装 }
  }

  private 构造提示(发声者: 发声者, 讲述: 讲述计划, 待决摘要: readonly Record<string, unknown>[]): string {
    return [
      `发声者：${JSON.stringify(发声者)}`,
      `韵律参数配置：${JSON.stringify(this.参数)}`,
      `讲述计划：${JSON.stringify(讲述.导出快照())}`,
      `待决提及（只为这些提及决策）的上游决策与参考信息：${JSON.stringify(待决摘要)}`,
      '【理论原理与工程映射说明】',
      '1. Wallace Chafe (1988/1994) 隐性韵律与语调单位（Intonation Unit, IU）理论：读者默读书面语时会生成内部听觉节奏，标点即 IU 的呼吸边界。一个 IU 大致承载一个新信息，受工作记忆容量限制。「延续调」表示语义未完、与下一条提及用逗号衔接；「终结调」表示意群收束、以终结标点收尾。',
      '「目标字数区间」只指提及主干这一句的长度；挂载的修辞扩展卫星另成句子，不计入这个区间。韵律参数中的「句长倾向」与「典型句长区间」是这个发声者的整体节奏，每条提及的区间按语境在其附近取舍。',
      '2. 冯胜利 (2000/2018) 汉语韵律句法学：汉语基本音步为双音节，音步齐整读来庄重，参差读来随口。「音步偏好」为「随语域自动」时，按该发声者与听话人的语域选择音步策略；否则按偏好选择。「语气助词补偿」为「禁用」时句尾助词填 null；其他取值下，句尾助词用于补足音步或带出口气，由这个发声者的说话习惯决定用不用、用哪个。',
      '3. 结尾标点按这句话的语气与调型选择，从 JSON 协议的枚举中选取；延续调用逗号。',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(韵律决策Schema))}`,
    ].join('\n')
  }
}

export let 韵律理论定义: 理论定义<韵律封装理论参数> = {
  说明书: 韵律封装理论.说明书,
  参数Schema: 韵律封装理论参数Schema,
  执行: async ({ ir, 参数, 作用对象, 模型, 限定节拍 }) => {
    let 发声者key = 要求发声者对象(作用对象, '韵律')
    let 讲述 = 要求产物(ir.讲述, '韵律', '讲述')
    let 目标提及列表 = 筛选限定节拍(讲述.获得发声者提及列表(发声者key), 讲述, 限定节拍)
    if (目标提及列表.length === 0) return { 韵律封装: new Map() }
    let 产出 = await new 韵律封装理论({ 模型, 参数 }).应用({
      内容: 要求产物(ir.内容, '韵律', '内容'),
      讲述,
      发声者: ir.发声者.获得(发声者key),
      目标提及列表,
      语域: ir.语域,
      言语行为: ir.言语行为,
      评价策略: ir.评价策略,
      信息裁剪: ir.信息裁剪,
      修辞扩展: ir.修辞扩展,
      信息结构: ir.信息结构,
      词汇映射: ir.词汇映射,
    })
    return { 韵律封装: 产出.韵律封装 }
  },
}

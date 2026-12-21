import { z } from 'zod'
import { 构造工作台风格 } from '../autonomous/ir-workbench-slices.js'
import { 正文候选, 正文结构Schema } from '../ir/body-candidate.js'
import type { 命题提及, 话语计划 } from '../ir/discourse-plan.js'
import { 构造任务模式成文系统提示, 构造基础IR, type 题目类型 } from '../ir/ir-planner.js'
import type {
  信息结构注解,
  信息裁剪注解,
  修辞扩展注解,
  可渲染IR,
  礼貌策略注解,
  言语行为注解,
  评价策略注解,
  词汇映射注解,
  语域注解,
} from '../ir/ir.js'
import { 构造全篇正文提示, 编译IR渲染清单 } from '../render/render-manifest.js'
import {
  人设参数Schema,
  成文排版参数Schema,
  提取有效理论约束,
  理论参数集Schema,
  type 人设参数配置,
  type 成文排版参数配置,
  type 理论参数集配置,
} from '../runtime/config.js'
import { JSON模型调用器, 模型校验失败, type 模型调用记录, type 模型连接参数 } from '../runtime/json-model-caller.js'
import { 评价与级差理论 } from '../theories/appraisal-theory.js'
import { 内容构建理论 } from '../theories/content-theory.js'
import { 话语组织理论 } from '../theories/discourse-theory.js'
import { 信息结构理论 } from '../theories/information-structure-theory.js'
import { 信息裁剪理论 } from '../theories/information-trimming-theory.js'
import { 词汇映射理论 } from '../theories/lexical-mapping-theory.js'
import { 礼貌策略理论 } from '../theories/politeness-theory.js'
import { 韵律封装理论 } from '../theories/prosody-theory.js'
import { 语域理论 } from '../theories/register-theory.js'
import { 修辞扩展理论 } from '../theories/rhetorical-expansion-theory.js'
import { 言语行为理论 } from '../theories/speech-act-theory.js'
import type { 模型调用器 } from '../theories/type/theory-types.js'
import { 编译讲述要求 } from './delivery-style.js'
import { 规划流水线, type 流水线计划 } from './pipeline-plan.js'
import { 判断句长偏差, 构造句长要求, 统计句长, 调整断句 } from './sentence-length.js'

export type 规划写作输入 = Readonly<{
  写作任务: string
  题目类型: 题目类型
  人设: 人设参数配置
  理论: 理论参数集配置
  参考例句?: readonly string[] | undefined
  成文排版?: 成文排版参数配置 | undefined
}>

export type 规划写作结果 = Readonly<{
  最终IR: 可渲染IR
  正文: string
  写作说明: string
  流水线计划: 流水线计划
  有效理论约束: Record<string, Record<string, unknown>>
  操作轨迹: readonly string[]
  调用记录: readonly 模型调用记录[]
  总耗时毫秒: number
}>

let 运行选项Schema = z
  .object({
    创作温度: z.number().min(0).max(2).default(0.65),
    推导温度: z.number().min(0).max(2).default(0.3),
    每步最多尝试: z.number().int().min(1).max(10).default(4),
    内容最多重排: z.number().int().min(0).max(5).default(2),
    断句最多调整: z.number().int().min(0).max(5).default(2),
  })
  .strict()

export type 规划写作选项 = z.input<typeof 运行选项Schema>

/** 未启用的理论只向下游提供不带倾向的取值，不会写入最终渲染清单。 */
let 中性注解 = {
  礼貌策略: { 面子威胁度: '低', 策略: '直接无缓冲' } satisfies 礼貌策略注解,
  言语行为: { 行为: '断言', 确定度: 0.5 } satisfies 言语行为注解,
  评价策略: {
    态度类型: '无显性评价',
    介入方式: '独白断言',
    级差力度: '低',
    修饰方式: '零修饰白描',
    目标修饰词: null,
  } satisfies 评价策略注解,
  信息裁剪: { 保留该提及: true, 省略题元列表: [], 并入目标提及: null } satisfies 信息裁剪注解,
  修辞扩展: { 核心性: '主干核心', 卫星列表: [] } satisfies 修辞扩展注解,
  信息结构: { 焦点类型: '平铺信息焦点', 预设依据: null, 信息包装: '新信息引入' } satisfies 信息结构注解,
}

function 铺满提及<T>(话语: 话语计划, 值: T): ReadonlyMap<命题提及, T> {
  return new Map(话语.获得提及列表().map((提及) => [提及, 值]))
}

/** 内容的时间关系可能使讲述顺序无解，此时带着原因重新规划内容，次数用尽则报错。 */
async function 规划内容与话语(
  基础: Omit<可渲染IR, '内容' | '话语'>,
  计划: 流水线计划,
  人设: 人设参数配置,
  模型: 模型调用器,
  最多重排: number,
): Promise<Pick<可渲染IR, '内容' | '话语'>> {
  let 内容理论 = new 内容构建理论({ 模型, 参数: 计划.内容 })
  let 话语理论 = new 话语组织理论({ 人设, 模型, 参数: 计划.话语 })
  let 提示任务 = 基础.提示任务
  for (let 次 = 0; ; 次++) {
    let { 内容 } = await 内容理论.应用({ ...基础, 提示任务 })
    try {
      let { 话语 } = await 话语理论.应用({ ...基础, 内容 })
      return { 内容, 话语 }
    } catch (错误) {
      if (错误 instanceof 模型校验失败 === false || 次 >= 最多重排) throw 错误
      提示任务 = `${基础.提示任务}\n此前的内容规划无法安排讲述顺序，请简化时间范围与事件先后。校验原因：${错误.原因}`
    }
  }
}

/** 按依赖推进可选理论，互不依赖的理论同时执行。 */
async function 推进可选理论(ir: 可渲染IR, 计划: 流水线计划, 人设: 人设参数配置, 模型: 模型调用器): Promise<可渲染IR> {
  let { 内容, 话语 } = ir
  let 语域: 语域注解 | undefined =
    计划.语域 === null ? undefined : new 语域理论({ 参数: 计划.语域 }).applySync({ 内容 }).语域
  let 上游 = {
    ...ir,
    语域: 语域 ?? { 语场话题: 内容.获得核心话题(), 权力差: 0, 社交距离: 0.5, 语式媒介: '独白' as const },
  }

  let 求信息结构 = async (): Promise<ReadonlyMap<命题提及, 信息结构注解> | undefined> =>
    计划.结构 === null ? undefined : (await new 信息结构理论({ 人设, 模型, 参数: 计划.结构 }).应用(上游)).信息结构

  let 求语用链 = async (): Promise<Omit<可渲染IR, keyof typeof ir> & Partial<可渲染IR>> => {
    let 礼貌策略 =
      计划.礼貌 === null ? undefined : (await new 礼貌策略理论({ 人设, 模型, 参数: 计划.礼貌 }).应用(上游)).礼貌策略
    let 含礼貌 = { ...上游, 礼貌策略: 礼貌策略 ?? 铺满提及(话语, 中性注解.礼貌策略) }
    let 言语行为 =
      计划.行为 === null ? undefined : (await new 言语行为理论({ 人设, 模型, 参数: 计划.行为 }).应用(含礼貌)).言语行为
    let 含行为 = { ...含礼貌, 言语行为: 言语行为 ?? 铺满提及<言语行为注解>(话语, 中性注解.言语行为) }
    let [评价策略, 信息裁剪] = await Promise.all([
      计划.评价 === null
        ? undefined
        : new 评价与级差理论({ 人设, 模型, 参数: 计划.评价 }).应用(含行为).then((产出) => 产出.评价策略),
      计划.裁剪 === null
        ? undefined
        : new 信息裁剪理论({ 人设, 模型, 参数: 计划.裁剪 }).应用(含行为).then((产出) => 产出.信息裁剪),
    ])
    let 含评价裁剪 = {
      ...含行为,
      评价策略: 评价策略 ?? 铺满提及<评价策略注解>(话语, 中性注解.评价策略),
      信息裁剪: 信息裁剪 ?? 铺满提及<信息裁剪注解>(话语, 中性注解.信息裁剪),
    }
    let [修辞扩展, 词汇映射] = await Promise.all([
      计划.扩展 === null
        ? undefined
        : new 修辞扩展理论({ 人设, 模型, 参数: 计划.扩展 }).应用(含评价裁剪).then((产出) => 产出.修辞扩展),
      计划.词汇 === null
        ? undefined
        : new 词汇映射理论({ 人设, 模型, 参数: 计划.词汇 }).应用(含评价裁剪).then((产出) => 产出.词汇映射),
    ])
    return { 礼貌策略, 言语行为, 评价策略, 信息裁剪, 修辞扩展, 词汇映射 }
  }

  let [信息结构, 语用] = await Promise.all([求信息结构(), 求语用链()])
  let 韵律产出 = await new 韵律封装理论({ 人设, 模型, 参数: 计划.韵律 }).应用({
    语域: 上游.语域,
    话语,
    言语行为: 语用.言语行为 ?? 铺满提及<言语行为注解>(话语, 中性注解.言语行为),
    评价策略: 语用.评价策略 ?? 铺满提及<评价策略注解>(话语, 中性注解.评价策略),
    信息裁剪: 语用.信息裁剪 ?? 铺满提及<信息裁剪注解>(话语, 中性注解.信息裁剪),
    修辞扩展: 语用.修辞扩展 ?? 铺满提及<修辞扩展注解>(话语, 中性注解.修辞扩展),
    信息结构: 信息结构 ?? 铺满提及<信息结构注解>(话语, 中性注解.信息结构),
    词汇映射: 语用.词汇映射 ?? 铺满提及<词汇映射注解>(话语, { 谓词目标词: null, 实体目标词表: new Map() }),
  })
  return { ...ir, ...语用, 语域, 信息结构, 韵律封装: 韵律产出.韵律封装 }
}

/**
 * 先由模型规划流水线与参数，再按计划依次执行语言学理论，最后单独成文。
 * 用户指定的参数原样生效；参考例句只参与规划，不会进入内容规划与成文。
 */
export class 规划写作运行器 {
  private readonly 模型连接: 模型连接参数
  private readonly 选项: z.output<typeof 运行选项Schema>

  public constructor(模型连接: 模型连接参数, 选项?: 规划写作选项) {
    this.模型连接 = 模型连接
    this.选项 = 运行选项Schema.parse(选项 ?? {})
  }

  public async 运行(输入: 规划写作输入): Promise<规划写作结果> {
    let 开始时间 = Date.now()
    let 人设 = 人设参数Schema.parse(输入.人设)
    let 指定理论 = 理论参数集Schema.parse(输入.理论)
    let 成文排版 = 成文排版参数Schema.parse(输入.成文排版 ?? { 输出标题: true, 段落分隔符: '\n\n' })
    let 模型 = new JSON模型调用器(this.模型连接, { 温度: this.选项.推导温度, 最多轮次: this.选项.每步最多尝试 })

    let 计划 = await 规划流水线({
      模型,
      写作任务: 输入.写作任务,
      题目类型: 输入.题目类型,
      人设,
      理论: 指定理论,
      参考例句: 输入.参考例句 ?? [],
      温度: this.选项.创作温度,
    })

    let 讲述要求 = 编译讲述要求(计划.讲述)
    let 提示任务 =
      讲述要求.length === 0
        ? 输入.写作任务
        : [输入.写作任务, '讲述方式（与任务要求冲突时以任务为准）：', ...讲述要求.map((项) => `- ${项}`)].join('\n')
    let { 理由, 讲述: _讲述, 听话人, ...理论参数 } = 计划
    let 风格 = 构造工作台风格(人设, 成文排版, 理论参数)
    let 基础 = 构造基础IR({ 原始任务: 输入.写作任务, 提示任务, 题目类型: 输入.题目类型, 风格, 听话人 })
    let 内容与话语 = await 规划内容与话语(基础, 计划, 人设, 模型, this.选项.内容最多重排)
    let { 话语 } = 内容与话语
    let 最终IR = await 推进可选理论({ ...基础, ...内容与话语 }, 计划, 人设, 模型)

    let 句长区间 = 计划.韵律.典型句长区间
    let 候选 = await 模型.调用JSON(
      '成文',
      构造任务模式成文系统提示(输入.题目类型),
      [构造全篇正文提示(编译IR渲染清单(最终IR, 风格), 提示任务, 风格, 输入.题目类型), 构造句长要求(句长区间)].join(
        '\n',
      ),
      正文结构Schema.transform((结构) => new 正文候选({ 结构, 话语, ...成文排版 })),
      { 温度: this.选项.创作温度 },
    )
    for (let 次 = 0; 次 < this.选项.断句最多调整; 次++) {
      let 偏差 = 判断句长偏差(候选.获得正文(), 句长区间)
      if (偏差 === '符合') break
      候选 = await 调整断句({ 模型, 候选, 区间: 句长区间, 偏差, 成文排版 })
    }

    let 正文 = 候选.获得正文()
    let 调用记录 = 模型.获得记录()
    let 句长 = 统计句长(正文)
    return {
      最终IR,
      正文,
      写作说明: 理由,
      流水线计划: 计划,
      有效理论约束: 提取有效理论约束(指定理论),
      操作轨迹: [
        ...调用记录.map((项) =>
          项.校验错误 === null
            ? `${项.阶段}：完成（${String(项.耗时毫秒)}ms）`
            : `${项.阶段}：第 ${String(项.轮次)} 次未通过校验，已要求修正`,
        ),
        `句长：${句长.join('/')} 字，目标 ${句长区间.join('～')} 字，${判断句长偏差(正文, 句长区间)}`,
      ],
      调用记录,
      总耗时毫秒: Date.now() - 开始时间,
    }
  }
}

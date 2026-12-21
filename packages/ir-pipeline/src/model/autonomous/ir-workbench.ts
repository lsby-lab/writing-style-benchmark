import { z } from 'zod'
import { 正文候选, 正文结构Schema } from '../ir/body-candidate.js'
import { 内容传输Schema } from '../ir/content-schema.js'
import { 话语计划传输Schema } from '../ir/discourse-schema.js'
import { 构造任务模式成文系统提示, 构造基础IR, type 题目类型 } from '../ir/ir-planner.js'
import type { 可渲染IR } from '../ir/ir.js'
import { 构造全篇正文提示, 编译IR渲染清单 } from '../render/render-manifest.js'
import {
  人设参数Schema,
  成文排版参数Schema,
  理论参数集Schema,
  type 人设参数配置,
  type 成文排版参数配置,
  type 理论参数集配置,
} from '../runtime/config.js'
import { 评价决策Schema } from '../theories/appraisal-theory.js'
import { 信息结构决策Schema } from '../theories/information-structure-theory.js'
import { 信息裁剪决策Schema } from '../theories/information-trimming-theory.js'
import { 词汇映射决策Schema } from '../theories/lexical-mapping-theory.js'
import { 礼貌决策Schema } from '../theories/politeness-theory.js'
import { 韵律决策Schema } from '../theories/prosody-theory.js'
import { 语域理论 } from '../theories/register-theory.js'
import { 言语行为决策Schema } from '../theories/speech-act-theory.js'
import {
  可查看IR字段Schema,
  应用确定性理论到IR,
  提交推理切片到IR,
  构造工作台风格,
  自主修辞扩展决策Schema,
  读取序列化IR切片,
  type 部分写作IR,
} from './ir-workbench-slices.js'

export type { 部分写作IR }

export type 自主写作工作台配置 = Readonly<{
  写作任务: string
  题目类型: 题目类型
  /** 这次的话是说给谁听或写给谁看的。 */
  听话人: string
  人设: 人设参数配置
  理论: 理论参数集配置
  成文排版?: 成文排版参数配置 | undefined
}>

export type 工具定义 = Readonly<{
  名称: string
  描述: string
  输入Schema: z.ZodObject<z.ZodRawShape>
  输入JsonSchema: Record<string, unknown>
  执行: (原始参数: unknown) => unknown
}>

let 批量步骤Schema = z
  .object({
    tool: z.enum([
      'set_content',
      'plan_discourse',
      'apply_register',
      'apply_politeness',
      'apply_speech_act',
      'apply_appraisal',
      'apply_trimming',
      'apply_expansion',
      'apply_information_structure',
      'apply_lexical_mapping',
      'apply_prosody',
      'inspect_ir',
      'compile_render_manifest',
      'submit_article',
    ]),
    args: z.record(z.string(), z.unknown()).describe('对应工具的参数对象'),
  })
  .strict()

let 批量调用输入Schema = z
  .object({ steps: z.array(批量步骤Schema).min(1).max(20).describe('按顺序执行的工具调用步骤列表') })
  .strict()

/**
 * 纯自然语言驱动的写作 IR 工作台：
 * 每个语言学理论都是一个独立工具。智能体先构建最简可渲染 IR（内容 + 话语），
 * 再自由选择任意可选理论工具进行增量优化，最后调用渲染工具交付正文。
 */
export class 写作IR工作台 {
  private readonly ir: 部分写作IR
  private readonly 人设: 人设参数配置
  private readonly 理论: 理论参数集配置
  private readonly 成文排版: 成文排版参数配置
  private readonly 操作轨迹: string[] = []
  private 最终正文: string | null = null

  public constructor(配置: 自主写作工作台配置) {
    if (配置.写作任务.trim() === '') throw new Error('写作任务不能为空')
    if (配置.听话人.trim() === '') throw new Error('听话人不能为空')
    this.人设 = 人设参数Schema.parse(配置.人设)
    this.理论 = 理论参数集Schema.parse(配置.理论)
    this.成文排版 = 成文排版参数Schema.parse(配置.成文排版 ?? { 输出标题: true, 段落分隔符: '\n\n' })
    let 占位风格 = 构造工作台风格(this.人设, this.成文排版, this.理论)
    this.ir = 构造基础IR({
      原始任务: 配置.写作任务.trim(),
      提示任务: 配置.写作任务.trim(),
      题目类型: 配置.题目类型,
      风格: 占位风格,
      听话人: 配置.听话人.trim(),
    })
  }

  public 是否已完成(): boolean {
    return this.最终正文 !== null
  }

  public 获得最终正文(): string | null {
    return this.最终正文
  }

  public 获得操作轨迹(): readonly string[] {
    return [...this.操作轨迹]
  }

  public 获得人设配置(): 人设参数配置 {
    return this.人设
  }

  /** 只要「内容」与「话语」就绪，即构成最简可渲染 IR（其余 9 个理论均为可选增强层）。 */
  public 获得可渲染IR快照(): 可渲染IR | null {
    if (this.ir.内容 === undefined || this.ir.话语 === undefined) {
      return null
    }
    return {
      原始任务: this.ir.原始任务,
      提示任务: this.ir.提示任务,
      题目类型: this.ir.题目类型,
      人设: this.ir.人设,
      内容: this.ir.内容,
      话语: this.ir.话语,
      语域: this.ir.语域,
      礼貌策略: this.ir.礼貌策略,
      言语行为: this.ir.言语行为,
      评价策略: this.ir.评价策略,
      信息裁剪: this.ir.信息裁剪,
      修辞扩展: this.ir.修辞扩展,
      信息结构: this.ir.信息结构,
      词汇映射: this.ir.词汇映射,
      韵律封装: this.ir.韵律封装,
    }
  }

  public 获得IR就绪状态(): Record<string, boolean> {
    return {
      内容: this.ir.内容 !== undefined,
      话语: this.ir.话语 !== undefined,
      语域: this.ir.语域 !== undefined,
      礼貌策略: this.ir.礼貌策略 !== undefined,
      言语行为: this.ir.言语行为 !== undefined,
      评价策略: this.ir.评价策略 !== undefined,
      信息裁剪: this.ir.信息裁剪 !== undefined,
      修辞扩展: this.ir.修辞扩展 !== undefined,
      信息结构: this.ir.信息结构 !== undefined,
      词汇映射: this.ir.词汇映射 !== undefined,
      韵律封装: this.ir.韵律封装 !== undefined,
      最终正文: this.最终正文 !== null,
    }
  }

  public 列出工具(): readonly 工具定义[] {
    let 查看IR输入Schema = z
      .object({
        fields: z
          .array(可查看IR字段Schema)
          .optional()
          .describe('按需指定要查看的 IR 字段；不传时仅返回各字段就绪状态摘要'),
      })
      .strict()
    let 编译清单输入Schema = z.object({}).strict()
    let 提交正文输入Schema = z
      .object({ article: 正文结构Schema.describe('依据渲染清单生成的结构化正文（含标题与各片段正文列表）') })
      .strict()

    let 切片工具 = (
      名称: string,
      描述: string,
      理论: '内容' | '话语' | '礼貌' | '行为' | '评价' | '裁剪' | '扩展' | '结构' | '词汇' | '韵律',
      输入Schema: z.ZodObject<z.ZodRawShape>,
    ): 工具定义 => ({
      名称,
      描述,
      输入Schema,
      输入JsonSchema: z.toJSONSchema(输入Schema) as Record<string, unknown>,
      执行: (原始参数: unknown): unknown => {
        let 结果 = 提交推理切片到IR(this.ir, 理论, 原始参数, () => this.获得IR就绪状态())
        this.最终正文 = null
        this.操作轨迹.push(`理论:${理论}`)
        return 结果
      },
    })

    let 基础工具列表: 工具定义[] = [
      切片工具(
        'set_content',
        '【最简IR必需-第1步】构建语义内容模型（实体、时间范围、事件与命题；否定/可能/必然放入命题算子）。返回结果附带「话语预计算约束」供 plan_discourse 查表。',
        '内容',
        内容传输Schema,
      ),
      切片工具(
        'plan_discourse',
        '【最简IR必需-第2步】在内容之上编排片段顺序、视角主体、Reichenbach 参照事件与提及序列。完成后即构成最简可渲染 IR，可随时优化或直接渲染。',
        '话语',
        话语计划传输Schema,
      ),
      {
        名称: 'apply_register',
        描述: '【可选增强】设置交际语域（语式媒介、权力差、社交距离），依据内容核心话题确定性计算语域注解。',
        输入Schema: 语域理论.参数Schema,
        输入JsonSchema: z.toJSONSchema(语域理论.参数Schema) as Record<string, unknown>,
        执行: (原始参数: unknown): unknown => {
          let 结果 = 应用确定性理论到IR(this.ir, '语域', 原始参数, () => this.获得IR就绪状态())
          this.最终正文 = null
          this.操作轨迹.push('理论:语域')
          return 结果
        },
      },
      切片工具(
        'apply_politeness',
        '【可选增强】依据 Brown & Levinson 礼貌理论，为话语中的每条提及评估面子威胁度并选择缓冲策略。',
        '礼貌',
        礼貌决策Schema,
      ),
      切片工具(
        'apply_speech_act',
        '【可选增强】依据言语行为理论，为每条提及分配语力（断言/质问/祈使/感叹/反讽）及 [0,1] 情绪强度（质问需填针对题元，感叹需填情绪极性）。',
        '行为',
        言语行为决策Schema,
      ),
      切片工具(
        'apply_appraisal',
        '【可选增强】依据 Martin & White 评价理论，为每条提及分配态度类型、介入方式、级差力度与修饰方式（零修饰白描/动词内化时目标修饰词为 null）。',
        '评价',
        评价决策Schema,
      ),
      切片工具(
        'apply_trimming',
        '【可选增强】控制零形回指、论元省略与同片段合并（省略题元须属原命题论元，合并不得成环，每条命题至少保留一次有效提及）。',
        '裁剪',
        信息裁剪决策Schema,
      ),
      切片工具(
        'apply_expansion',
        '【可选增强】依据修辞结构理论（RST）为每条提及标注核心性与扩展卫星（最多 5 条；已省略的提及不得挂载卫星）。',
        '扩展',
        自主修辞扩展决策Schema,
      ),
      切片工具(
        'apply_information_structure',
        '【可选增强】依据信息结构与替代语义，为每条提及分配信息包装与焦点类型（对比纠偏焦点需填预设依据）。',
        '结构',
        信息结构决策Schema,
      ),
      切片工具(
        'apply_lexical_mapping',
        '【可选增强】为每条提及选择贴合语域的谓词目标词与实体词替换（原概念须属于当前命题的论元概念原型）。',
        '词汇',
        词汇映射决策Schema,
      ),
      切片工具(
        'apply_prosody',
        '【可选增强】依据汉语韵律句法与语调单位理论，为每条提及分配语调单位数、边界调型、音步策略、句尾助词、字数区间与标点。',
        '韵律',
        韵律决策Schema,
      ),
      {
        名称: 'inspect_ir',
        描述: '查看当前 IR 各层就绪状态，或按字段名读取已构建的 IR 切片内容。',
        输入Schema: 查看IR输入Schema,
        输入JsonSchema: z.toJSONSchema(查看IR输入Schema) as Record<string, unknown>,
        执行: (原始参数: unknown): unknown => {
          let { fields } = 查看IR输入Schema.parse(原始参数)
          if (fields === undefined || fields.length === 0) {
            return { 当前IR状态: this.获得IR就绪状态() }
          }
          let 切片: Record<string, unknown> = {}
          for (let 字段 of fields) {
            切片[字段] = 读取序列化IR切片(this.ir, 字段)
          }
          return { 当前IR状态: this.获得IR就绪状态(), 切片 }
        },
      },
      {
        名称: 'compile_render_manifest',
        描述: '当最简 IR（内容 + 话语）就绪后即可随时调用，编译生成当前 IR 的确定性渲染清单（未调用的可选理论自动跳过）。拿到清单后再撰写正文并调用 submit_article 提交。',
        输入Schema: 编译清单输入Schema,
        输入JsonSchema: z.toJSONSchema(编译清单输入Schema) as Record<string, unknown>,
        执行: (原始参数: unknown): unknown => {
          编译清单输入Schema.parse(原始参数)
          let 可渲染 = this.获得可渲染IR快照()
          if (可渲染 === null) {
            let 状态 = this.获得IR就绪状态()
            let 缺失 = ['内容', '话语'].filter((键) => 状态[键] === false)
            throw new Error(`最简 IR 尚未就绪，无法编译渲染清单。仍缺少: ${缺失.join('、')}`)
          }
          let 渲染风格 = 构造工作台风格(this.人设, this.成文排版, this.理论, 可渲染.语域)
          let 清单 = 编译IR渲染清单(可渲染, 渲染风格)
          let 渲染提示 = 构造全篇正文提示(清单, this.ir.提示任务, 渲染风格, this.ir.题目类型)
          this.操作轨迹.push('编译渲染清单')
          return { 系统提示: 构造任务模式成文系统提示(this.ir.题目类型), 渲染清单: 渲染提示 }
        },
      },
      {
        名称: 'submit_article',
        描述: '提交最终生成的结构化正文（含标题与各片段正文列表）。工具会校验片段数量与顺序完整性，成功后即完成本次写作任务。',
        输入Schema: 提交正文输入Schema,
        输入JsonSchema: z.toJSONSchema(提交正文输入Schema) as Record<string, unknown>,
        执行: (原始参数: unknown): unknown => {
          let { article } = 提交正文输入Schema.parse(原始参数)
          let 可渲染 = this.获得可渲染IR快照()
          if (可渲染 === null) {
            throw new Error('最简 IR（内容 + 话语）尚未就绪，请先完成内容与话语规划并调用 compile_render_manifest')
          }
          let 候选 = new 正文候选({
            结构: article,
            话语: 可渲染.话语,
            输出标题: this.成文排版.输出标题,
            段落分隔符: this.成文排版.段落分隔符,
          })
          let 正文 = 候选.获得正文()
          this.最终正文 = 正文
          this.操作轨迹.push('提交最终正文')
          return {
            状态: '已完成',
            正文字数: 正文.length,
            提示: '正文已通过校验并保存。若无需继续修改，请立即调用工具名精确为 __submit_result__（注意前后各两个下划线）的工具提交最终交付结果结束任务，切勿拼错为 __submit_result，也切勿重复调用 submit_article。',
          }
        },
      },
    ]

    let 工具映射 = new Map<string, 工具定义>(基础工具列表.map((工具) => [工具.名称, 工具]))

    let 批量工具: 工具定义 = {
      名称: 'batch_tools',
      描述: '【高效融合调用】按顺序批量执行多个工作台工具（推荐在 plan_discourse 成功后，用它一轮打包多个可选理论 + compile_render_manifest）。采用断点保留策略：某步失败时立即停止，前面成功步骤已保留在工作台状态中，下一轮只需修正失败步骤即可。',
      输入Schema: 批量调用输入Schema,
      输入JsonSchema: z.toJSONSchema(批量调用输入Schema) as Record<string, unknown>,
      执行: (原始参数: unknown): unknown => {
        let { steps } = 批量调用输入Schema.parse(原始参数)
        let 步骤结果: Record<string, unknown>[] = []
        for (let 索引 = 0; 索引 < steps.length; 索引++) {
          let 步骤 = steps[索引]
          if (步骤 === undefined) continue
          let 目标工具 = 工具映射.get(步骤.tool)
          if (目标工具 === undefined) {
            return {
              全部成功: false,
              已完成步数: 步骤结果.length,
              失败步骤索引: 索引,
              失败工具: 步骤.tool,
              错误信息: `未知的批量子工具: ${步骤.tool}`,
              步骤结果,
            }
          }
          try {
            let 输出 = 目标工具.执行(步骤.args)
            步骤结果.push({ index: 索引, tool: 步骤.tool, status: '成功', output: 输出 })
          } catch (错误) {
            let 错误信息 = 错误 instanceof Error ? 错误.message : String(错误)
            步骤结果.push({ index: 索引, tool: 步骤.tool, status: '失败', error: 错误信息 })
            return {
              全部成功: false,
              已完成步数: 步骤结果.filter((项) => 项['status'] === '成功').length,
              失败步骤索引: 索引,
              失败工具: 步骤.tool,
              错误信息,
              步骤结果,
              提示: '前面已成功的步骤状态与约束已保留在工作台中。请修正失败步骤及后续步骤后继续调用。',
            }
          }
        }
        return { 全部成功: true, 已完成步数: 步骤结果.length, 步骤结果 }
      },
    }

    return [...基础工具列表, 批量工具]
  }
}

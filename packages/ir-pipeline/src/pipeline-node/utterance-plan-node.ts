import { z } from 'zod'
import {
  判断事件先后,
  判断范围先后,
  判断范围包含,
  描述命题,
  获得命题语义,
  type 世界模型,
  type 事件,
  type 互动话步节点,
  type 原子命题,
  type 发声者,
  type 叙事大纲节拍,
  type 句子节点,
  type 场景节点,
  type 小句节点,
  type 序列节点,
  type 时体状态,
  type 时间范围,
  type 时间视角,
  type 论元实现,
  type 话语实体,
  type 话语节点,
  type 题元角色,
} from '../model/ir/ir.js'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'
import { 建立编号表, 描述无效引用 } from '../tools/tools.js'

let 时体状态Schema = z.enum(['已然', '进行', '未然', '恒常', '习惯重复'])

let 提及Schema = z
  .object({
    命题key: z.string().trim().min(1),
    叙述用途: z.enum(['首次呈现', '补充', '复提']),
    时体: 时体状态Schema.nullable(),
    呈现阶段: z.enum(['起始', '持续', '完成', '不适用']),
    时间视角: z.discriminatedUnion('类型', [
      z.object({ 类型: z.literal('主线') }).strict(),
      z
        .object({
          类型: z.literal('局部回望'),
          时间范围key: z.string().min(1),
          参照事件key: z.string().min(1).nullable(),
        })
        .strict(),
      z
        .object({
          类型: z.literal('局部预告'),
          时间范围key: z.string().min(1),
          参照事件key: z.string().min(1).nullable(),
        })
        .strict(),
    ]),
  })
  .strict()

let 单节拍话步Schema = z
  .object({
    话语单元列表: z
      .array(
        z
          .object({
            发声者名称: z.string().trim().min(1),
            听话人名称: z.string().trim().min(1).nullable(),
            附带言语: z.string().trim().min(1).nullable(),
            提及列表: z.array(提及Schema),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

export let 话步规划参数Schema = z.object({ 互动组织方式: z.enum(['对白交替', '叙述主导', '自然混合']) }).strict()

export type 话步规划参数 = z.infer<typeof 话步规划参数Schema>

/**
 * 话步规划节点逐节拍展开互动话步、时间视角与命题提及细节，合成完整初始话语树。
 * 理论基础：Genette 局部回望（Analepsis）、局部预告（Prolepsis）与话语互动轮次展开。
 * 逐节拍独立调用模型，避免单次大规划导致的上下文过载与整树重算。
 */
export class 话步规划节点 extends 流水线节点<话步规划参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '话步规划',
    依据: 'Genette 局部时间视角理论与微观话步交互组织',
    解决的问题: '根据叙事大纲逐节拍展开谁对谁说的话语单元、局部回望或预告视角与命题呈现方式，生成初始话语树',
    适用情形: '在叙事大纲之后、表达层节点之前补全微观话步结构',
    输入: { 形态: '中间表示', 槽位: ['发声者们', '世界', '叙事大纲'] },
    输出: { 形态: '中间表示', 槽位: ['话语树'] },
    改写结构: true,
  }
  public override readonly 最多修复次数 = 2
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(话步规划参数Schema, 原始参数)
    this.模型 = this.包装模型(模型)
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    return this.规划全部节拍(输入, [])
  }

  protected override 检查(_输入: 节点输入, 产出: 节点产出): readonly string[] {
    if (产出.形态 !== '中间表示') return ['产出形态必须为中间表示']
    return 产出.ir.话语树 === undefined ? ['未生成话语树'] : []
  }

  protected override async 修复(输入: 节点输入, _上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出> {
    return this.规划全部节拍(输入, 问题列表)
  }

  private async 规划全部节拍(输入: 节点输入, 修复意见: readonly string[]): Promise<节点产出> {
    let ir = this.要求中间表示(输入)
    if (ir.世界 === undefined) throw new Error('话步规划节点缺少世界模型')
    if (ir.叙事大纲 === undefined) throw new Error('话步规划节点缺少叙事大纲')
    let 世界 = ir.世界
    let 大纲 = ir.叙事大纲

    let 范围表 = 建立编号表(世界.时间范围们, 'T')
    let 事件表 = 建立编号表(世界.事件们, 'EV')
    let 命题表 = 建立编号表(世界.命题们, 'P')

    let 已提及命题 = new Set<string>()
    let 已提及事件 = new Set<string>()
    let 时间进度栈: Array<Map<string, Set<事件>>> = []
    let 最近叙述事件 = new Map<string, Set<事件>>()

    let 场景分组: Array<{
      场景说明: string
      时间范围: 时间范围
      参照事件: 事件 | null
      视角主体: 话语实体 | null
      节拍列表: 序列节点[]
    }> = []

    for (let 节拍 of 大纲.节拍列表) {
      if (节拍.进入方式.类型 === '回忆') {
        时间进度栈.push(最近叙述事件)
        最近叙述事件 = new Map<string, Set<事件>>()
      } else if (节拍.进入方式.类型 === '返回') {
        最近叙述事件 = 时间进度栈.pop() ?? new Map<string, Set<事件>>()
      }

      let 节拍产物 = await this.规划单节拍({
        任务摘要: ir.任务摘要,
        发声者们: ir.发声者们,
        世界,
        节拍,
        范围表,
        事件表,
        命题表,
        已提及命题,
        已提及事件,
        最近叙述事件,
        修复意见,
      })

      for (let 命题key of 节拍产物.新提及命题) 已提及命题.add(命题key)
      for (let 事件key of 节拍产物.新提及事件) 已提及事件.add(事件key)
      let 节拍范围key = 范围表.取编号(节拍.时间范围)
      for (let 事件 of 节拍产物.主线新事件) {
        let 集 = 最近叙述事件.get(节拍范围key) ?? new Set()
        集.add(事件)
        最近叙述事件.set(节拍范围key, 集)
      }

      let 节拍节点: 序列节点 = Object.freeze({
        类型: '序列',
        叙事功能: 节拍.叙事功能,
        进入方式: 节拍.进入方式,
        目标字数: 节拍.目标字数,
        子节点: Object.freeze(节拍产物.话步节点们),
      })

      let 上一组 = 场景分组.at(-1)
      if (上一组 !== undefined && 上一组.场景说明 === 节拍.场景说明) 上一组.节拍列表.push(节拍节点)
      else
        场景分组.push({
          场景说明: 节拍.场景说明,
          时间范围: 节拍.时间范围,
          参照事件: 节拍.参照事件,
          视角主体: 节拍.视角主体,
          节拍列表: [节拍节点],
        })
    }

    let 场景节点们: 场景节点[] = 场景分组.map((组) =>
      Object.freeze({
        类型: '场景',
        说明: 组.场景说明,
        时间范围: 组.时间范围,
        参照事件: 组.参照事件,
        视角主体: 组.视角主体,
        内容: Object.freeze({ 类型: '序列', 子节点: Object.freeze(组.节拍列表) }),
      }),
    )
    let 话语树: 话语节点 =
      场景节点们.length === 1 && 场景节点们[0] !== undefined
        ? 场景节点们[0]
        : Object.freeze({ 类型: '序列', 子节点: Object.freeze(场景节点们) })

    return { 形态: '中间表示', ir: { ...ir, 话语树 } }
  }

  private async 规划单节拍(参数: {
    任务摘要: string
    发声者们: readonly 发声者[]
    世界: 世界模型
    节拍: 叙事大纲节拍
    范围表: ReturnType<typeof 建立编号表<时间范围>>
    事件表: ReturnType<typeof 建立编号表<事件>>
    命题表: ReturnType<typeof 建立编号表<原子命题>>
    已提及命题: ReadonlySet<string>
    已提及事件: ReadonlySet<string>
    最近叙述事件: ReadonlyMap<string, ReadonlySet<事件>>
    修复意见: readonly string[]
  }): Promise<{ 话步节点们: 互动话步节点[]; 新提及命题: Set<string>; 新提及事件: Set<string>; 主线新事件: Set<事件> }> {
    let { 世界, 节拍, 范围表, 事件表, 命题表 } = 参数
    let 节拍信息 = {
      key: 节拍.key,
      场景说明: 节拍.场景说明,
      叙事功能: 节拍.叙事功能,
      进入方式: 节拍.进入方式.类型,
      当前时间范围key: 范围表.取编号(节拍.时间范围),
      当前参照事件key: 节拍.参照事件 === null ? null : 事件表.取编号(节拍.参照事件),
      目标字数: 节拍.目标字数,
    }

    let 命题清单 = 节拍.负责命题们.map((p) => {
      let 范围 = this.获得命题时间范围(p)
      let 事件 = p.类型 === '事件断言' ? p.事件 : null
      return {
        key: 命题表.取编号(p),
        类型: p.类型,
        语义概要: 描述命题(p),
        合法呈现阶段: p.类型 === '事件断言' ? ['起始', '持续', '完成'] : ['不适用'],
        所属时间范围key: 范围 === null ? null : 范围表.取编号(范围),
        关联事件key: 事件 === null ? null : 事件表.取编号(事件),
        是否已在前序节拍出场: 参数.已提及命题.has(命题表.取编号(p)),
        须用时间视角: this.获得须用时间视角(世界, 节拍, 范围表, p, 参数.最近叙述事件),
      }
    })

    let 提示 = [
      `任务摘要：${参数.任务摘要}`,
      `发声者列表：${JSON.stringify(参数.发声者们.map((者) => ({ 名称: 者.名称, 类别: 者.类别, 描述: 者.描述 })))}`,
      `话步规划参数：${JSON.stringify(this.参数)}`,
      `当前节拍：${JSON.stringify(节拍信息)}`,
      `本节拍负责讲述的命题：${JSON.stringify(命题清单)}`,
      '请把本节拍的命题组织为话语单元列表，并严格遵守以下规则：',
      '1. 本节拍列出的每个命题 key 至少被提及一次，且只能使用本节拍列出的命题 key。',
      '2. 「是否已在前序节拍出场」为 false 的命题，首次提及时「叙述用途」必须填「首次呈现」，同一节拍后续再次提及填「补充」或「复提」；已出场的命题填「补充」或「复提」。',
      '3. 每条提及的「时间视角」类型须与该命题的「须用时间视角」一致；标为「局部回望或局部预告」时，按内容判断它发生在当前之前还是之后。局部回望与局部预告须填写 { 类型, 时间范围key: 该命题的所属时间范围key, 参照事件key: 该命题的关联事件key }。',
      '4. 使用「主线」视角的事件请按时间顺序排列；插叙早先的事用「局部回望」，提前说到将来的事用「局部预告」。',
      '5. 局部预告的事在说话时尚未发生，时体填「未然」。',
      ...(参数.修复意见.length === 0 ? [] : [`全局修复意见：${参数.修复意见.join('；')}`]),
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(单节拍话步Schema))}`,
    ].join('\n')

    return this.模型.调用JSON(
      `话步规划:${节拍.key}`,
      '你是微观话步规划器。将单个节拍的命题分配给发声者与听话人，并准确标注时间视角与呈现阶段。',
      提示,
      单节拍话步Schema.transform((数据) => this.水合单节拍(参数, 数据)),
    )
  }

  private 水合单节拍(
    参数: {
      发声者们: readonly 发声者[]
      世界: 世界模型
      节拍: 叙事大纲节拍
      范围表: ReturnType<typeof 建立编号表<时间范围>>
      事件表: ReturnType<typeof 建立编号表<事件>>
      命题表: ReturnType<typeof 建立编号表<原子命题>>
      已提及命题: ReadonlySet<string>
      已提及事件: ReadonlySet<string>
      最近叙述事件: ReadonlyMap<string, ReadonlySet<事件>>
    },
    数据: z.infer<typeof 单节拍话步Schema>,
  ): { 话步节点们: 互动话步节点[]; 新提及命题: Set<string>; 新提及事件: Set<string>; 主线新事件: Set<事件> } {
    let { 世界, 节拍, 范围表, 事件表, 命题表 } = 参数
    let 问题: string[] = []
    let 允许命题集 = new Set(节拍.负责命题们.map((p) => 命题表.取编号(p)))
    let 发声者名称们 = 参数.发声者们.map((者) => 者.名称)
    let 本节已提及命题 = new Set(参数.已提及命题)
    let 本节已提及事件 = new Set(参数.已提及事件)
    let 本节覆盖命题 = new Set<string>()
    let 节拍范围key = 范围表.取编号(节拍.时间范围)
    let 本节主线事件 = new Set<事件>(参数.最近叙述事件.get(节拍范围key) ?? [])
    let 新提及命题 = new Set<string>()
    let 新提及事件 = new Set<string>()
    let 主线新事件 = new Set<事件>()
    let 话步节点们: 互动话步节点[] = []

    for (let 单元 of 数据.话语单元列表) {
      let 发声者: 发声者
      try {
        发声者 = this.查找发声者(参数.发声者们, 单元.发声者名称)
      } catch {
        问题.push(描述无效引用('发声者名称', 单元.发声者名称, '发声者列表中的名称', 发声者名称们))
        continue
      }
      let 听话人: 发声者 | null = null
      if (单元.听话人名称 !== null) {
        try {
          听话人 = this.查找发声者(参数.发声者们, 单元.听话人名称)
        } catch {
          问题.push(
            描述无效引用(
              '听话人名称',
              单元.听话人名称,
              '发声者列表中的名称；说给读者或不在列表中的人听时填 null',
              发声者名称们,
            ),
          )
          continue
        }
      }
      if (听话人 !== null && 听话人.名称 === 发声者.名称) 问题.push('听话人不能是发声者自己')
      if (单元.提及列表.length === 0 && 单元.附带言语 === null) 问题.push('话语单元至少要有一条提及或一项附带言语')

      let 句子们: 句子节点[] = []
      if (单元.附带言语 !== null) {
        句子们.push(Object.freeze({ 类型: '句子', 附带文本: 单元.附带言语, 小句列表: Object.freeze([]) }))
      }
      for (let 提及 of 单元.提及列表) {
        let 命题 = 命题表.编号到节点.get(提及.命题key)
        if (命题 === undefined || 允许命题集.has(提及.命题key) === false) {
          问题.push(描述无效引用('命题key', 提及.命题key, '本节拍负责的命题 key', 允许命题集))
          continue
        }
        if (命题.类型 === '事件断言' ? 提及.呈现阶段 === '不适用' : 提及.呈现阶段 !== '不适用') {
          问题.push(`命题 ${提及.命题key} 的呈现阶段与命题类型不一致`)
          continue
        }
        let 视角: 时间视角 = Object.freeze({ 类型: '主线' })
        if (提及.时间视角.类型 !== '主线') {
          let { 类型, 时间范围key, 参照事件key } = 提及.时间视角
          let 时间范围 = 范围表.编号到节点.get(时间范围key)
          if (时间范围 === undefined) {
            问题.push(描述无效引用(`${类型}的时间范围key`, 时间范围key, '时间范围的 key', 范围表.全部编号))
            continue
          }
          let 参照事件 = 参照事件key === null ? null : (事件表.编号到节点.get(参照事件key) ?? null)
          视角 = Object.freeze({ 类型, 时间范围, 参照事件 })
        }

        let 被谈范围 = 视角.类型 === '主线' ? 节拍.时间范围 : 视角.时间范围
        let 被谈参照 = 视角.类型 === '主线' ? 节拍.参照事件 : 视角.参照事件
        let 命题事件 = 命题.类型 === '事件断言' ? 命题.事件 : null
        let 命题范围 = this.获得命题时间范围(命题)
        if (命题.类型 === '事件断言' && 命题范围 !== null && this.范围包含(世界, 被谈范围, 命题范围) === false) {
          问题.push(
            `命题 ${提及.命题key} 不属于被谈时间范围（不在当前时间范围的事件，早先的用局部回望，将来的用局部预告）`,
          )
        }
        if (命题.类型 === '时限状态' && this.范围包含(世界, 命题.有效范围, 被谈范围) === false) {
          问题.push(`状态命题 ${提及.命题key} 的有效范围未覆盖被谈时间范围`)
        }
        if (命题事件 !== null && 被谈参照 === null) {
          问题.push(`描述具体事件 ${提及.命题key} 时须提供参照事件（局部回望与局部预告请填写参照事件key）`)
        }

        let 相对时间 = this.判断相对时间(世界, 节拍, 命题, 本节主线事件)
        if (视角.类型 === '局部回望' && 相对时间 === '之后') {
          问题.push(`命题 ${提及.命题key} 晚于当前主线，不能用局部回望，请改用局部预告`)
        }
        if (视角.类型 === '局部预告' && 相对时间 === '之前') {
          问题.push(`命题 ${提及.命题key} 早于当前主线，不能用局部预告，请改用局部回望`)
        }
        if (视角.类型 === '局部预告' && 提及.时体 === '已然') {
          问题.push(`命题 ${提及.命题key} 是局部预告，时体不能填已然`)
        }

        let 命题事件key = 命题事件 === null ? null : 事件表.取编号(命题事件)
        switch (提及.叙述用途) {
          case '首次呈现':
            if (本节已提及命题.has(提及.命题key)) 问题.push(`命题 ${提及.命题key} 被重复首次呈现`)
            break
          case '补充':
          case '复提':
            if (
              本节已提及命题.has(提及.命题key) === false &&
              (命题事件key === null || 本节已提及事件.has(命题事件key) === false)
            ) {
              问题.push(`提及 ${提及.命题key} 补充或复提了尚未呈现的命题或事件`)
            }
            break
        }

        let 时体: 时体状态 = 提及.时体 ?? (视角.类型 === '局部预告' ? '未然' : '已然')
        if (命题事件 !== null && 视角.类型 === '主线') {
          for (let 之前 of 本节主线事件) {
            if (this.事件先于(世界, 命题事件, 之前)) {
              问题.push(`主线提及 ${提及.命题key} 倒退到早先事件，请改用局部回望`)
            }
          }
          本节主线事件.add(命题事件)
          主线新事件.add(命题事件)
        }
        if (命题事件key !== null) {
          本节已提及事件.add(命题事件key)
          新提及事件.add(命题事件key)
        }
        本节已提及命题.add(提及.命题key)
        本节覆盖命题.add(提及.命题key)
        新提及命题.add(提及.命题key)

        let 小句 = this.构造初始小句(命题, 提及.叙述用途, 时体, 提及.呈现阶段, 视角)
        句子们.push(Object.freeze({ 类型: '句子', 小句列表: Object.freeze([小句]) }))
      }

      let 话步内容: 话语节点 =
        句子们.length === 1 && 句子们[0] !== undefined
          ? 句子们[0]
          : Object.freeze({ 类型: '序列', 子节点: Object.freeze(句子们) })
      话步节点们.push(Object.freeze({ 类型: '互动话步', 发声者, 听话人, 内容: 话步内容 }))
    }

    for (let 命题 of 节拍.负责命题们) {
      let 命题key = 命题表.取编号(命题)
      if (本节覆盖命题.has(命题key) === false) {
        问题.push(`节拍 ${节拍.key} 漏掉了负责命题 ${命题key}`)
      }
    }
    if (问题.length > 0) throw new Error(`话步规划校验失败：\n${问题.join('\n')}`)

    return { 话步节点们, 新提及命题, 新提及事件, 主线新事件 }
  }

  /** 给出命题在本节拍应使用的时间视角；世界模型没有给出先后时，由模型按内容判断回望还是预告。 */
  private 获得须用时间视角(
    世界: 世界模型,
    节拍: 叙事大纲节拍,
    范围表: ReturnType<typeof 建立编号表<时间范围>>,
    命题: 原子命题,
    最近叙述事件: ReadonlyMap<string, ReadonlySet<事件>>,
  ): string {
    if (this.须离开主线(世界, 节拍, 范围表, 命题, 最近叙述事件) === false) return '主线'
    switch (this.判断相对时间(世界, 节拍, 命题, 最近叙述事件.get(范围表.取编号(节拍.时间范围)) ?? new Set())) {
      case '之前':
        return '局部回望'
      case '之后':
        return '局部预告'
      case '未知':
        return '局部回望或局部预告'
    }
  }

  /** 判断命题所说的事相对当前主线的先后；已讲到更晚的事件时，早于该事件的都算之前。 */
  private 判断相对时间(
    世界: 世界模型,
    节拍: 叙事大纲节拍,
    命题: 原子命题,
    已叙述事件: ReadonlySet<事件>,
  ): '之前' | '之后' | '未知' {
    let 范围 = this.获得命题时间范围(命题)
    if (范围 === null) return '未知'
    if (判断范围先后(世界, 范围, 节拍.时间范围)) return '之前'
    if (判断范围先后(世界, 节拍.时间范围, 范围)) return '之后'
    if (命题.类型 !== '事件断言') return '未知'
    for (let 之前 of 已叙述事件) {
      if (this.事件先于(世界, 命题.事件, 之前)) return '之前'
    }
    if (节拍.参照事件 === null) return '未知'
    if (this.事件先于(世界, 命题.事件, 节拍.参照事件)) return '之前'
    return this.事件先于(世界, 节拍.参照事件, 命题.事件) ? '之后' : '未知'
  }

  private 须离开主线(
    世界: 世界模型,
    节拍: 叙事大纲节拍,
    范围表: ReturnType<typeof 建立编号表<时间范围>>,
    命题: 原子命题,
    最近叙述事件: ReadonlyMap<string, ReadonlySet<事件>>,
  ): boolean {
    let 命题范围 = this.获得命题时间范围(命题)
    if (命题.类型 === '事件断言') {
      if (this.范围包含(世界, 节拍.时间范围, 命题.事件.时间范围) === false) return true
      if (节拍.参照事件 === null) return true
      let 已有 = 最近叙述事件.get(范围表.取编号(节拍.时间范围))
      if (已有 !== undefined) {
        for (let 之前 of 已有) {
          if (this.事件先于(世界, 命题.事件, 之前)) return true
        }
      }
      return false
    }
    if (命题.类型 === '时限状态' && 命题范围 !== null) {
      return this.范围包含(世界, 命题范围, 节拍.时间范围) === false
    }
    return false
  }

  private 范围包含(世界: 世界模型, 外: 时间范围, 内: 时间范围): boolean {
    return 判断范围包含(世界, 外, 内)
  }

  private 事件先于(世界: 世界模型, 先: 事件, 后: 事件): boolean {
    return 判断事件先后(世界, 先, 后)
  }

  private 获得命题时间范围(命题: 原子命题): 时间范围 | null {
    switch (命题.类型) {
      case '事件断言':
        return 命题.事件.时间范围
      case '时限状态':
        return 命题.有效范围
      case '一般判断':
        return null
    }
  }

  private 构造初始小句(
    命题: 原子命题,
    叙述用途: '首次呈现' | '补充' | '复提',
    时体: 时体状态,
    呈现阶段: '起始' | '持续' | '完成' | '不适用',
    时间视角: 时间视角,
  ): 小句节点 {
    let 语义 = 获得命题语义(命题)
    let 论元实现表: Partial<Record<题元角色, 论元实现>> = {}
    for (let [角色, 实体] of Object.entries(语义.论元表) as Array<[题元角色, 话语实体]>) {
      论元实现表[角色] = Object.freeze({ 实体, 指称方式: '全名', 目标词: null, 评价: null })
    }
    return Object.freeze({
      命题,
      叙述用途,
      时体,
      呈现阶段,
      时间视角,
      谓词实现: Object.freeze({ 目标词: null, 评价: null }),
      论元实现表: Object.freeze(论元实现表),
    })
  }
}

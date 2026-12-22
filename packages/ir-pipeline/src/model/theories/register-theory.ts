import { z } from 'zod'
import type { 内容模型 } from '../ir/content-model.js'
import type { 语域注解 } from '../ir/ir.js'
import { 获得发声关系key, type 发声者 } from '../ir/speaker.js'
import { 要求产物, 语言学理论, type 理论定义, type 理论说明书 } from './type/theory-types.js'

export type 语域媒介 = '即时对话' | '短评吐槽' | '正式长文' | '独白'
export type 语域理论输入 = Readonly<{ 内容: 内容模型; 说话方: 发声者; 听话方: 发声者 | null }>
export type 语域理论配置 = Readonly<{ 参数: 语域理论参数 }>
export type 语域理论产出 = Readonly<{ 语域: ReadonlyMap<string, 语域注解> }>

export let 语域媒介Schema = z.enum(['即时对话', '短评吐槽', '正式长文', '独白'])

export let 语域理论参数Schema = z
  .object({
    权力差: z
      .number()
      .min(-1)
      .max(1)
      .describe(
        '说话方相对听话方的权力差，取值 -1～1：正值表示说话方地位更高、权力更大，负值表示听话方更高，0 表示平等',
      ),
    社交距离: z
      .number()
      .min(0)
      .max(1)
      .describe('说话方与听话方之间的社交疏离程度，取值 0～1：0 表示极为亲近，1 表示完全陌生'),
    语式媒介: 语域媒介Schema.describe('交际媒介与体裁模式：即时对话、短评吐槽、正式长文或独白'),
  })
  .strict()

export type 语域理论参数 = z.infer<typeof 语域理论参数Schema>

/**
 * 【学术理论】基于 Halliday 系统功能语言学（SFL）的语域理论（Register Theory）。
 * 对应语域三要素：语场（Field，即语场话题）、语旨（Tenor，即权力差与社交距离）与语式（Mode，即交际媒介），
 * 为下游语用与词汇模块提供某一说话方对某一听话方的交际语境基座。
 */
export class 语域理论 extends 语言学理论<语域理论输入, 语域理论产出> {
  public static readonly 参数Schema = 语域理论参数Schema
  public static readonly 说明书: 理论说明书 = {
    标识: '语域',
    依据: 'Halliday 系统功能语言学的语域三要素：语场（话题）、语旨（权力差与社交距离）、语式（交际媒介）',
    解决的问题:
      '某个发声者对某个听话方说话时，双方地位高低、关系远近与交际媒介各是什么，供下游的礼貌、言语行为与选词参考',
    适用情形:
      '发声者对特定的人或读者说话，措辞分寸会随双方地位与亲疏明显变化，或需要明确当面对话、短评、正式长文、独白等媒介',
    不必使用的情形:
      '这一方并不在对谁说话、措辞也不随对象变化，例如舞台说明或不面向特定读者的客观交代；或者下游没有理论会读取语域',
    作用范围: '发声者对',
    读取: '内容的核心话题',
    写入: '语域',
    硬依赖: ['内容'],
    软依赖: [],
  }
  public readonly 名称 = '语域理论'
  private readonly 参数: 语域理论参数

  public constructor(配置: 语域理论配置) {
    super()
    this.参数 = 语域理论参数Schema.parse(配置.参数)
  }

  public applySync(ir: 语域理论输入): 语域理论产出 {
    if (ir.听话方 !== null && ir.听话方.key === ir.说话方.key) {
      throw new Error(`语域的说话方与听话方不能是同一个发声者：${ir.说话方.key}`)
    }
    let 注解: 语域注解 = {
      语场话题: ir.内容.获得核心话题(),
      权力差: this.参数.权力差,
      社交距离: this.参数.社交距离,
      语式媒介: this.参数.语式媒介,
    }
    return { 语域: new Map([[获得发声关系key(ir.说话方.key, ir.听话方?.key ?? null), 注解]]) }
  }

  public async 应用(ir: 语域理论输入): Promise<语域理论产出> {
    return Promise.resolve(this.applySync(ir))
  }
}

export let 语域理论定义: 理论定义<语域理论参数> = {
  说明书: 语域理论.说明书,
  参数Schema: 语域理论参数Schema,
  执行: async ({ ir, 参数, 作用对象 }) => {
    if (作用对象.类型 !== '发声者对') throw new Error('语域理论的作用对象必须是发声者对')
    let 产出 = await new 语域理论({ 参数 }).应用({
      内容: 要求产物(ir.内容, '语域', '内容'),
      说话方: ir.发声者.获得(作用对象.说话方key),
      听话方: 作用对象.听话方key === null ? null : ir.发声者.获得(作用对象.听话方key),
    })
    return { 语域: 产出.语域 }
  },
}

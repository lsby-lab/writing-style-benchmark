import { z } from 'zod'
import type { 中间表示读者 } from './ir.js'
import { 规划错误, type 规划问题 } from './plan-errors.js'

export let 发声者类别Schema = z
  .enum(['人物', '叙述者', '舞台说明'])
  .describe('人物：故事或场景中开口说话的人；叙述者：在故事之外讲述或讲解的一方；舞台说明：交代场景、动作的说明文字')

export let 发声者Schema = z
  .object({
    key: z.string().trim().min(1),
    名称: z.string().trim().min(1).describe('正文里称呼这一方的名字或身份'),
    类别: 发声者类别Schema,
    描述: z.string().trim().min(1).describe('这一方是谁、和其他各方是什么关系、处在什么情境；不写说话方式'),
    说话方式: z
      .string()
      .trim()
      .min(1)
      .describe('这一方怎样说话：口吻、用词与说话习惯。只供各理论确定参数与标注，成文时看不到'),
  })
  .strict()

export type 发声者类别 = z.infer<typeof 发声者类别Schema>
/** 发声者经投影后，读者看不到的字段不出现，所以说话方式可能缺省。 */
export type 发声者 = Readonly<Omit<z.infer<typeof 发声者Schema>, '说话方式'> & { 说话方式?: string }>

/** 发声者各字段对哪些读者可见：说话方式只交给表达层理论，由它们落成标注。 */
let 字段可见范围: Readonly<Record<keyof z.infer<typeof 发声者Schema>, readonly 中间表示读者[] | '全部'>> = {
  key: '全部',
  名称: '全部',
  类别: '全部',
  描述: '全部',
  说话方式: ['表达'],
}

/** 一段文本中发出话语的各方。人物在世界层中有同 key 的实体，叙述者与舞台说明不属于故事世界。 */
export class 发声者表 {
  private readonly 表 = new Map<string, 发声者>()

  public constructor(列表: readonly z.input<typeof 发声者Schema>[], 投影来源?: readonly 发声者[]) {
    if (投影来源 !== undefined) {
      for (let 值 of 投影来源) this.表.set(值.key, Object.freeze({ ...值 }))
      return
    }
    let 问题: 规划问题[] = []
    for (let 项 of 列表) {
      let 值 = 发声者Schema.parse(项)
      if (this.表.has(值.key)) 问题.push({ 位置: `发声者 ${值.key}`, 原因: '发声者 key 重复' })
      this.表.set(值.key, Object.freeze(值))
    }
    if (this.表.size === 0) 问题.push({ 位置: '发声者列表', 原因: '至少需要一个发声者' })
    if ([...this.表.values()].filter((值) => 值.类别 === '舞台说明').length > 1)
      问题.push({ 位置: '发声者列表', 原因: '舞台说明最多一个' })
    if (问题.length > 0) throw new 规划错误(问题)
  }

  public 获得(key: string): 发声者 {
    let 值 = this.表.get(key)
    if (值 === undefined) throw new Error(`不存在的发声者：${key}`)
    return 值
  }

  public 包含(key: string): boolean {
    return this.表.has(key)
  }

  public 获得列表(): readonly 发声者[] {
    return Object.freeze([...this.表.values()])
  }

  /** 返回只含该读者可见字段的发声者表。 */
  public 投影(读者: 中间表示读者): 发声者表 {
    let 列表 = this.获得列表().map((值): 发声者 => {
      let 结果: Record<string, unknown> = {}
      for (let [字段, 范围] of Object.entries(字段可见范围)) {
        let 字段值 = (值 as Record<string, unknown>)[字段]
        if (字段值 !== undefined && (范围 === '全部' || 范围.includes(读者))) 结果[字段] = 字段值
      }
      return 结果 as 发声者
    })
    return new 发声者表([], 列表)
  }

  public 导出快照(): 发声者[] {
    return this.获得列表().map((值) => ({ ...值 }))
  }
}

/** 说话方与听话方之间的关系标识；听话方为 null 表示文本的读者或观众。 */
export function 获得发声关系key(说话方key: string, 听话方key: string | null): string {
  return `${说话方key}→${听话方key ?? '读者'}`
}

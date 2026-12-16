import { z } from 'zod'
import type { 话语计划 } from './discourse-plan.js'

export let 正文结构Schema = z
  .object({
    标题: z
      .string()
      .regex(/^[^\r\n]+$/u, '标题须单行')
      .trim()
      .min(1),
    片段列表: z
      .array(
        z
          .object({
            片段key: z.string().trim().min(1),
            正文: z
              .string()
              .regex(/^[^\r\n]+$/u, '片段正文须为连续自然段，段内不得换行')
              .trim()
              .min(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

export type 正文结构 = z.infer<typeof 正文结构Schema>

/** 正文候选表示与话语计划片段严格对齐的成文产物，守住标题与片段覆盖不变量。 */
export class 正文候选 {
  private readonly 结构: 正文结构
  private readonly 话语: 话语计划
  private readonly 题目类型: 'article' | 'rewrite' | 'dialogue'

  public constructor(输入: { 结构: 正文结构; 话语: 话语计划; 题目类型: 'article' | 'rewrite' | 'dialogue' }) {
    let 解析结构 = 正文结构Schema.parse(输入.结构)
    let 期望片段 = 输入.话语.获得片段列表()
    if (解析结构.片段列表.length !== 期望片段.length) {
      throw new Error(`正文片段数量（${解析结构.片段列表.length}）与话语计划（${期望片段.length}）不一致`)
    }
    for (let i = 0; i < 期望片段.length; i++) {
      let 项 = 解析结构.片段列表[i]
      let 期望 = 期望片段[i]
      if (项 === undefined || 期望 === undefined || 项.片段key !== 期望.key) {
        throw new Error(`正文第 ${i + 1} 段应为 ${期望?.key ?? '未知'}，实际为 ${项?.片段key ?? '缺失'}`)
      }
    }
    this.结构 = 解析结构
    this.话语 = 输入.话语
    this.题目类型 = 输入.题目类型
  }

  public 获得话语(): 话语计划 {
    return this.话语
  }

  public 获得结构(): 正文结构 {
    return structuredClone(this.结构)
  }

  public 获得正文(): string {
    let 正文 = this.结构.片段列表.map((片段) => 片段.正文).join('\n\n')
    return this.题目类型 === 'dialogue' ? 正文 : `${this.结构.标题}\n\n${正文}`
  }
}

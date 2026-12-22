import { z } from 'zod'
import { 规划错误 } from '../ir/plan-errors.js'
import type { 模型调用器 } from '../theories/type/theory-types.js'
import type { 可渲染IR } from './render-manifest.js'

export type 渲染前检查输入 = Readonly<{
  ir: 可渲染IR
  模型: 模型调用器
  /** 即将交给成文步骤的完整提示。 */
  渲染提示: string
}>

export type 渲染前检查结果 = Readonly<{
  /** 发现的问题，只陈述事实，交给修复规划；没有问题时为空。 */
  问题列表: readonly string[]
  /** 写进操作轨迹的一行记录。 */
  记录: string
}>

/** 渲染前检查的一项指标。各项检查互不依赖，同时执行。 */
export type 渲染前检查 = Readonly<{ 名称: string; 执行: (输入: 渲染前检查输入) => Promise<渲染前检查结果> }>

/** 统计字数，标点与空白不计。 */
export function 统计字数(文本: string): number {
  return [...文本.replace(/[^\p{L}\p{N}]/gu, '')].length
}

let 篇幅估计Schema = z
  .object({
    节拍估计: z
      .array(
        z
          .object({
            节拍key: z.string().trim().min(1),
            估计字数: z.number().int().min(0).describe('按这份提示成文时这个节拍大约写多少字，不计标点与空白'),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

/**
 * 篇幅检查：让模型读即将交给成文步骤的完整提示，估计每个节拍会写多少字。
 * 篇幅是大致范围，全文估计落在各节拍目标之和放宽容差后的范围内即不报问题；
 * 超出时逐条列出偏离自身目标的节拍，只陈述数字。
 */
export function 创建篇幅检查(容差: number): 渲染前检查 {
  return {
    名称: '篇幅',
    执行: async ({ ir, 模型, 渲染提示 }): Promise<渲染前检查结果> => {
      let 节拍们 = ir.讲述.获得节拍列表()
      let 目标表 = new Map(节拍们.map((节拍值) => [节拍值.key, 节拍值.片段.目标字数]))
      let 估计 = await 模型.调用JSON(
        '篇幅估计',
        '你是写作流程的检查者，只估计篇幅，不写正文。',
        [
          '下面是即将交给成文步骤的完整提示。估计严格按这份提示成文时，每个节拍大约会写多少字（不计标点与空白）。',
          '按清单里每条提及的命题与标注逐条估计：被省略的提及不写，扩展卫星会多出句子，附带言语照原样说出。只估计会写出来的长度，不要按目标字数倒推。',
          '',
          '## 成文提示',
          渲染提示,
          '',
          '## 本次要做的事',
          `为每个节拍给出估计字数，节拍依次为：${节拍们.map((节拍值) => 节拍值.key).join('、')}。`,
          `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(篇幅估计Schema))}`,
        ].join('\n'),
        篇幅估计Schema.transform((数据) => {
          let 结果 = new Map<string, number>()
          for (let 项 of 数据.节拍估计) {
            if (目标表.has(项.节拍key) === false || 结果.has(项.节拍key))
              throw new 规划错误([{ 位置: `节拍 ${项.节拍key}`, 原因: '不存在或重复的节拍' }])
            结果.set(项.节拍key, 项.估计字数)
          }
          let 缺少 = [...目标表.keys()].filter((key) => 结果.has(key) === false)
          if (缺少.length > 0) throw new 规划错误([{ 位置: '节拍估计', 原因: `缺少节拍：${缺少.join('、')}` }])
          return 结果
        }),
      )
      let 总估计 = [...估计.values()].reduce((和, 值) => 和 + 值, 0)
      let 目标下限 = 节拍们.reduce((和, 节拍值) => 和 + 节拍值.片段.目标字数[0], 0)
      let 目标上限 = 节拍们.reduce((和, 节拍值) => 和 + 节拍值.片段.目标字数[1], 0)
      let 过短 = 总估计 < 目标下限 * (1 - 容差)
      let 过长 = 总估计 > 目标上限 * (1 + 容差)
      let 记录 = `篇幅估计：约 ${String(总估计)} 字，目标 ${String(目标下限)}～${String(目标上限)} 字${过短 || 过长 ? '，偏离目标' : ''}`
      if (过短 === false && 过长 === false) return { 问题列表: [], 记录 }
      let 问题列表 = [
        `篇幅${过短 ? '不足' : '超出'}：按当前中间表示成文，估计全文约 ${String(总估计)} 字，各节拍目标之和为 ${String(目标下限)}～${String(目标上限)} 字。`,
        ...节拍们.flatMap((节拍值) => {
          let 值 = 估计.get(节拍值.key) ?? 0
          let [下限, 上限] = 节拍值.片段.目标字数
          return (过短 && 值 < 下限) || (过长 && 值 > 上限)
            ? [`节拍 ${节拍值.key}：估计约 ${String(值)} 字，目标 ${String(下限)}～${String(上限)} 字`]
            : []
        }),
      ]
      return { 问题列表, 记录 }
    },
  }
}

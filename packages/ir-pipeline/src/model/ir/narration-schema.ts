import { z } from 'zod'
import { 话语计划传输Schema } from './discourse-schema.js'

let 片段Schema = 话语计划传输Schema.shape.片段列表.element
let 提及Schema = 片段Schema.shape.提及列表.element

export let 叙事功能Schema = z
  .enum(['点题', '指向', '进展', '评议', '结局', '尾声'])
  .describe(
    'Labov 叙事结构中的功能：点题概括要讲什么；指向交代人物、时间、地点与处境；进展推动事情或论述向前；评议表明这件事的意义或说话人的态度；结局交代结果；尾声把话题收回当下',
  )

export let 话语单元Schema = z
  .object({
    key: z.string().trim().min(1),
    发声者key: z.string().trim().min(1),
    听话人key: z.string().trim().min(1).nullable().describe('这段话说给哪个发声者听；说给读者或观众时填 null'),
    附带言语: z
      .string()
      .trim()
      .min(1)
      .nullable()
      .describe('不带命题内容的言语行为，例如问候、应答、称呼、道谢、叹词；没有则填 null'),
    提及列表: z.array(提及Schema).describe('这段话传达的命题，按说出的先后排列'),
  })
  .strict()

export let 节拍Schema = 片段Schema
  .omit({ 提及列表: true })
  .extend({ 场景key: z.string().trim().min(1), 叙事功能: 叙事功能Schema, 话语单元列表: z.array(话语单元Schema).min(1) })
  .strict()

export let 讲述计划传输Schema = z
  .object({
    场景列表: z
      .array(z.object({ key: z.string().trim().min(1), 说明: z.string().trim().min(1) }).strict())
      .min(1)
      .describe('一段连续的时间与地点为一个场景；非叙事文本通常只有一个场景'),
    节拍列表: z.array(节拍Schema).min(1).describe('按讲出的先后排列'),
    节拍关系列表: z.array(
      z
        .object({
          源节拍key: z.string().trim().min(1),
          目标节拍key: z.string().trim().min(1),
          关系: 话语计划传输Schema.shape.关系列表.element.shape.关系,
        })
        .strict(),
    ),
  })
  .strict()

export type 叙事功能 = z.infer<typeof 叙事功能Schema>
export type 讲述计划传输数据 = z.infer<typeof 讲述计划传输Schema>

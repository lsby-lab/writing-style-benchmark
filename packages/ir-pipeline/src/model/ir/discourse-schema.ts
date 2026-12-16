import { z } from 'zod'
import { 时体状态Schema } from './content-schema.js'

export let 话语计划传输Schema = z
  .object({
    片段列表: z
      .array(
        z
          .object({
            key: z.string().trim().min(1),
            时间范围key: z.string().trim().min(1),
            参照事件key: z.string().trim().min(1).nullable(),
            视角主体key: z.string().trim().min(1),
            进入方式: z.discriminatedUnion('类型', [
              z.object({ 类型: z.literal('开篇') }).strict(),
              z.object({ 类型: z.literal('承接') }).strict(),
              z.object({ 类型: z.literal('细化') }).strict(),
              z.object({ 类型: z.literal('概括') }).strict(),
              z.object({ 类型: z.literal('转场') }).strict(),
              z.object({ 类型: z.literal('回忆') }).strict(),
              z.object({ 类型: z.literal('返回'), 返回片段key: z.string().trim().min(1) }).strict(),
            ]),
            目标字数: z.tuple([z.number().int().positive(), z.number().int().positive()]),
            提及列表: z
              .array(
                z
                  .object({
                    key: z.string().trim().min(1),
                    命题key: z.string().trim().min(1),
                    叙述用途: z.enum(['首次呈现', '补充', '复提']),
                    时体: 时体状态Schema,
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
                    ]),
                  })
                  .strict(),
              )
              .min(1),
          })
          .strict(),
      )
      .min(1),
    关系列表: z.array(
      z
        .object({
          源片段key: z.string().trim().min(1),
          目标片段key: z.string().trim().min(1),
          关系: z.enum(['叙事推进', '背景', '展开', '对照', '解释']),
        })
        .strict(),
    ),
  })
  .strict()

export type 话语计划传输数据 = z.infer<typeof 话语计划传输Schema>
export type 时体状态 = z.infer<typeof 时体状态Schema>

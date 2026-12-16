import { z } from 'zod'

export let 标识Schema = z.string().trim().min(1)
export let 题元角色Schema = z.enum(['施事', '受事', '与事', '工具', '处所', '原因', '目标'])
export let 命题算子Schema = z.enum(['否定', '可能', '必然'])
export let 时体状态Schema = z.enum(['已然', '进行', '未然', '恒常', '习惯重复'])
let 先后Schema = z.object({ 先key: 标识Schema, 后key: 标识Schema }).strict()

export let 命题语义Schema = z
  .object({ 谓词: 标识Schema, 论元: z.array(z.object({ 角色: 题元角色Schema, 实体key: 标识Schema }).strict()) })
  .strict()
export let 内容传输Schema = z
  .object({
    核心话题: 标识Schema,
    实体列表: z
      .array(
        z
          .object({ key: 标识Schema, 概念原型: 标识Schema, 实体类别: z.enum(['人称', '事物', '抽象概念', '事件']) })
          .strict(),
      )
      .min(1),
    时间范围列表: z.array(z.object({ key: 标识Schema, 说明: 标识Schema }).strict()).min(1),
    事件列表: z.array(z.object({ key: 标识Schema, 核心发生: 命题语义Schema, 时间范围key: 标识Schema }).strict()),
    命题列表: z
      .array(
        z.discriminatedUnion('类型', [
          z
            .object({
              key: 标识Schema,
              算子: z.array(命题算子Schema),
              类型: z.literal('事件断言'),
              事件key: 标识Schema,
            })
            .strict(),
          z
            .object({
              key: 标识Schema,
              算子: z.array(命题算子Schema),
              类型: z.literal('时限状态'),
              语义: 命题语义Schema,
              有效范围key: 标识Schema,
            })
            .strict(),
          z
            .object({
              key: 标识Schema,
              算子: z.array(命题算子Schema),
              类型: z.literal('一般判断'),
              语义: 命题语义Schema,
            })
            .strict(),
        ]),
      )
      .min(1),
    事件先后: z.array(先后Schema),
    范围先后: z.array(先后Schema),
    范围包含: z.array(z.object({ 外key: 标识Schema, 内key: 标识Schema }).strict()),
    内容关系列表: z.array(
      z
        .object({ 源key: 标识Schema, 目标key: 标识Schema, 关系: z.enum(['因果', '条件']), 反事实: z.boolean() })
        .strict(),
    ),
  })
  .strict()
export type 内容传输数据 = z.infer<typeof 内容传输Schema>
export type 题元角色 = z.infer<typeof 题元角色Schema>
export type 命题算子 = z.infer<typeof 命题算子Schema>
export type 时体状态 = z.infer<typeof 时体状态Schema>

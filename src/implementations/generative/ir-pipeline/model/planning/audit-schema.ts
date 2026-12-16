import { z } from 'zod'
import { 命题算子Schema, 时体状态Schema, 题元角色Schema } from './content-schema.js'

export let 候选核对Schema = z
  .object({
    序号: z.number().int().positive(),
    版本: z.number().int().positive(),
    片段核对: z
      .array(
        z
          .object({
            片段key: z.string().min(1),
            断言: z
              .array(
                z
                  .object({
                    证据: z
                      .object({
                        起始: z.number().int().nonnegative(),
                        结束: z.number().int().positive(),
                        原文: z.string().min(1),
                      })
                      .strict(),
                    提及key: z.string().min(1).nullable(),
                    类型: z.enum(['叙事事实', '修辞细节', '无法判断']),
                    谓词: z.string().min(1).nullable(),
                    论元: z.array(z.object({ 角色: 题元角色Schema, 实体key: z.string().min(1) }).strict()),
                    时间范围key: z.string().min(1).nullable(),
                    算子: z.array(命题算子Schema),
                    时体: 时体状态Schema.nullable(),
                    呈现阶段: z.enum(['起始', '持续', '完成', '不适用']).nullable(),
                    结论: z.enum(['一致', '新增事实', '事实冲突', '时间冲突', '未确定']),
                    说明: z.string().min(1),
                  })
                  .strict(),
              )
              .min(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()
export let 批量正文核对Schema = z.object({ 候选核对: z.array(候选核对Schema).min(1) }).strict()
export type 候选核对 = z.infer<typeof 候选核对Schema>

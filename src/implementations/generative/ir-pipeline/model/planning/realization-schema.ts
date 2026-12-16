import { z } from 'zod'

export let 正文结构Schema = z
  .object({
    标题: z
      .string()
      .regex(/^[^\r\n]+$/u, '标题须单行')
      .trim()
      .min(1),
    片段列表: z.array(z.object({ 片段key: z.string().trim().min(1), 正文: z.string().trim().min(1) }).strict()).min(1),
  })
  .strict()
export type 正文结构 = z.infer<typeof 正文结构Schema>

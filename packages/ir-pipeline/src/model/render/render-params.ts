import { z } from 'zod'

export let 渲染参数Schema = z
  .object({
    输出标题: z.boolean().describe('正文前是否单独一行写标题'),
    人物台词标注: z
      .enum(['不标注', '行首标注名称'])
      .describe('人物原样说出的话是否在行首写上人物名称加冒号，像剧本那样一人一行'),
  })
  .strict()

export type 渲染参数 = z.infer<typeof 渲染参数Schema>

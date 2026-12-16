import { z } from 'zod'

export let 批量语用决策Schema = z
  .object({
    提及决策: z.array(
      z
        .object({
          提及key: z.string().trim().min(1),
          保留该提及: z.boolean(),
          并入目标提及key: z.string().trim().min(1).nullable(),
          省略题元列表: z.array(z.enum(['施事', '受事', '与事', '工具', '处所', '原因', '目标'])),
          面子威胁度: z.enum(['低', '中', '高']),
          礼貌策略: z.enum(['直接无缓冲', '正礼貌拉近', '负礼貌退让', '隐晦暗示', '嘴硬缓冲']),
          言语行为: z.enum(['断言', '质问', '祈使', '感叹', '反讽']),
          情绪强度: z.number().min(0).max(1),
          谓词目标词: z.string().trim().min(1).nullable(),
          实体词替换: z.array(
            z.object({ 原概念: z.string().trim().min(1), 目标词: z.string().trim().min(1) }).strict(),
          ),
        })
        .strict(),
    ),
  })
  .strict()

export type 语用决策数据 = z.infer<typeof 批量语用决策Schema>

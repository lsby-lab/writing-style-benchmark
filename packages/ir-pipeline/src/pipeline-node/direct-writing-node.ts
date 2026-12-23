import { z } from 'zod'
import {
  流水线节点,
  type 模型调用器,
  type 节点产出,
  type 节点说明书,
  type 节点输入,
} from '../model/pipeline/pipeline-node.js'

export let 直接行文参数Schema = z.object({}).strict()

export type 直接行文参数 = z.infer<typeof 直接行文参数Schema>

let 直接行文输出Schema = z
  .object({ 正文: z.string().trim().min(1).describe('最终交给用户的文字，不附加说明') })
  .strict()

/**
 * 直接行文节点读取用户的话与现成稿件，一次写出用户要的文字。
 * 里面保存了模型调用器，不经过中间表示。
 * 可以通过它完成不需要重新规划内容的写作，也可以直接回答用户关于稿件的问题。
 */
export class 直接行文节点 extends 流水线节点<直接行文参数> {
  public override readonly 说明书: 节点说明书 = {
    标识: '直接行文',
    依据: '端到端文本生成：不经中间表示，直接由原文得到结果',
    解决的问题: '通读用户给的文字，一次写出用户要的结果；可以沿用原有的内容、原句和口吻，也可以回答问题',
    适用情形:
      '所需内容在用户给的文字里已经基本具备，改动遍布全文但不必重新构思；或用户只是在提问。需要重新构思内容、情节或人物时，分层规划的流水线写得更扎实',
    输入: { 形态: '自然语言' },
    输出: { 形态: '自然语言' },
  }
  public override readonly 最多修复次数 = 0
  private readonly 模型: 模型调用器

  public constructor(模型: 模型调用器, 原始参数: unknown) {
    super(直接行文参数Schema, 原始参数)
    this.模型 = this.包装模型(模型)
  }

  protected override async 实现(输入: 节点输入): Promise<节点产出> {
    let 结果 = await this.模型.调用JSON(
      '直接行文',
      '你是文字编辑。先弄清用户最后想拿到什么，再直接写出它。',
      [
        this.要求自然语言(输入),
        '',
        '用户没有要求改动的内容与原句尽量保留；用户在提问时直接回答，不改稿。',
        `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(直接行文输出Schema))}`,
      ].join('\n'),
      直接行文输出Schema,
    )
    return { 形态: '自然语言', 文本: 结果.正文 }
  }

  protected override 检查(_输入: 节点输入, 产出: 节点产出): readonly string[] {
    return 产出.形态 === '自然语言' ? [] : ['产出形态必须为自然语言']
  }

  protected override async 修复(输入: 节点输入): Promise<节点产出> {
    return this.实现(输入)
  }
}

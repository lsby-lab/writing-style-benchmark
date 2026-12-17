import { z } from 'zod'
import type { 内容模型 } from '../ir/content-model.js'
import type { 语域注解 } from '../ir/ir.js'
import { 语言学理论 } from './type/theory-types.js'

export type 语域媒介 = '即时对话' | '短评吐槽' | '正式长文' | '独白'
export type 语域理论输入 = Readonly<{ 内容: 内容模型 }>
export type 语域理论配置 = Readonly<{ 参数: 语域理论参数 }>
export type 语域理论产出 = Readonly<{ 语域: 语域注解 }>

export let 语域媒介Schema = z.enum(['即时对话', '短评吐槽', '正式长文', '独白'])

export let 语域理论参数Schema = z
  .object({
    权力差: z.number().describe('说话人相对听话人的权力差（正值表示说话人地位更高）'),
    社交距离: z.number().describe('说话人与听话人之间的社交疏离程度（0～1）'),
    语式媒介: 语域媒介Schema.describe('交际媒介与体裁模式'),
  })
  .strict()

export type 语域理论参数 = z.infer<typeof 语域理论参数Schema>

/**
 * 语域理论基于系统功能语言学（SFL）语域框架，统一确立语场（话题）、语旨（权力差与社交距离）
 * 与语式（交际媒介），供下游语用理论按需依赖。
 */
export class 语域理论 extends 语言学理论<语域理论输入, 语域理论产出> {
  public static readonly 参数Schema = 语域理论参数Schema
  public readonly 名称 = '语域理论'
  private readonly 参数: 语域理论参数

  public constructor(配置: 语域理论配置) {
    super()
    this.参数 = 语域理论参数Schema.parse(配置.参数)
  }

  public applySync(ir: 语域理论输入): 语域理论产出 {
    return {
      语域: {
        语场话题: ir.内容.获得核心话题(),
        权力差: this.参数.权力差,
        社交距离: this.参数.社交距离,
        语式媒介: this.参数.语式媒介,
      },
    }
  }

  public async 应用(ir: 语域理论输入): Promise<语域理论产出> {
    return Promise.resolve(this.applySync(ir))
  }
}

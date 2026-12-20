import {
  模型主导写作运行器,
  type 人设参数配置,
  type 成文排版参数配置,
  type 理论参数集配置,
  type 自主写作模型配置,
} from '@lsby/writing-style-benchmark-ir-pipeline'
import { 生成实现, type 生成输入 } from '../../../base/generative.js'

export type 自主写作基准配置 = {
  模型: 自主写作模型配置
  人设: 人设参数配置
  理论: 理论参数集配置
  成文排版?: 成文排版参数配置 | undefined
}

export type 可序列化自主写作基准配置 = Omit<自主写作基准配置, '模型'> & {
  模型: Omit<自主写作模型配置, '密钥'> & { 密钥: string }
}

/** 基准侧的 IR 自主写作实现：由模型自主调度语言学工具构建最简 IR、增量优化并成文。 */
export class 基准自主写作实现 extends 生成实现 {
  public readonly 名称 = 'ir-autonomous-workbench'
  public readonly 说明 = '纯自然语言驱动的自主写作工作台（最简 IR 起步，按需选择理论工具增量优化并成文）。'
  public override readonly 配置: 可序列化自主写作基准配置
  private readonly 原始配置: 自主写作基准配置

  public constructor(配置: 自主写作基准配置) {
    super()
    this.原始配置 = 配置
    this.配置 = { ...配置, 模型: { ...配置.模型, 密钥: 配置.模型.密钥 === '' ? '' : '***' } }
  }

  public async 生成正文(输入: 生成输入): Promise<string> {
    if (输入.题目 === undefined) {
      throw new Error('基准自主写作实现要求显式传入题目与题目类型（kind）')
    }
    let 模型配置 = this.原始配置.模型
    let 运行器 = new 模型主导写作运行器(
      { baseUrl: 模型配置.地址, apiKey: 模型配置.密钥, model: 模型配置.模型, 支持温度: 模型配置.支持温度 },
      { 最大轮次: 50, 温度: 模型配置.规划温度 },
    )
    let 结果 = await 运行器.运行({
      写作任务: 输入.写作任务,
      题目类型: 输入.题目.kind,
      人设: this.原始配置.人设,
      理论: this.原始配置.理论,
      成文排版: this.原始配置.成文排版,
      归档目录: 输入.记录目录,
    })
    return 结果.正文
  }
}

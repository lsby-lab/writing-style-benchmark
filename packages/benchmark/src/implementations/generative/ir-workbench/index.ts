import {
  规划写作运行器,
  type 人设参数配置,
  type 成文排版参数配置,
  type 理论参数集配置,
  type 自主写作模型配置,
} from '@lsby/writing-style-benchmark-ir-pipeline'
import fs from 'node:fs'
import path from 'node:path'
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

/** 基准侧的 IR 自主写作实现：由模型先规划流水线与参数，再依次执行语言学理论并成文。 */
export class 基准自主写作实现 extends 生成实现 {
  public readonly 名称 = 'ir-planned-pipeline'
  public readonly 说明 = '由模型先规划启用的理论与参数，再按计划执行流水线并单独成文。'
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
    let 运行器 = new 规划写作运行器(
      {
        baseUrl: 模型配置.地址,
        apiKey: 模型配置.密钥,
        model: 模型配置.模型,
        支持温度: 模型配置.支持温度,
        支持JSON模式: 模型配置.支持JSON模式,
      },
      { 创作温度: 模型配置.渲染温度, 推导温度: 模型配置.规划温度, 每步最多尝试: 模型配置.规划最多轮次 },
    )
    let 结果 = await 运行器.运行({
      写作任务: 输入.写作任务,
      题目类型: 输入.题目.kind,
      人设: this.原始配置.人设,
      理论: this.原始配置.理论,
      成文排版: this.原始配置.成文排版,
    })
    if (输入.记录目录 !== undefined && 输入.记录目录.trim() !== '') {
      let 输出目录 = path.resolve(输入.记录目录)
      fs.mkdirSync(输出目录, { recursive: true })
      fs.writeFileSync(
        path.join(输出目录, 'content-model.json'),
        JSON.stringify(结果.最终IR.内容.导出快照(), null, 2),
        'utf8',
      )
      fs.writeFileSync(
        path.join(输出目录, 'discourse-plan.json'),
        JSON.stringify(结果.最终IR.话语.导出快照(), null, 2),
        'utf8',
      )
      fs.writeFileSync(path.join(输出目录, 'pipeline-plan.json'), JSON.stringify(结果.流水线计划, null, 2), 'utf8')
      fs.writeFileSync(
        path.join(输出目录, 'execution-meta.json'),
        JSON.stringify(
          {
            模式: '先规划后执行流水线',
            生成时间: new Date().toISOString(),
            模型: 模型配置.模型,
            写作任务: 输入.写作任务,
            题目类型: 输入.题目.kind,
            写作说明: 结果.写作说明,
            有效理论约束: 结果.有效理论约束,
            总耗时毫秒: 结果.总耗时毫秒,
            操作轨迹: 结果.操作轨迹,
            调用记录: 结果.调用记录,
          },
          null,
          2,
        ),
        'utf8',
      )
      fs.writeFileSync(path.join(输出目录, 'result.txt'), 结果.正文, 'utf8')
    }
    return 结果.正文
  }
}

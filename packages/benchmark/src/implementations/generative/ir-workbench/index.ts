import { 写作运行器, type 写作运行选项, type 模型连接参数 } from '@lsby/writing-style-benchmark-ir-pipeline'
import fs from 'node:fs'
import path from 'node:path'
import { 生成实现, type 生成输入 } from '../../../base/generative.js'

export type IR写作基准配置 = { 模型: 模型连接参数; 选项?: 写作运行选项 | undefined }

function 写入JSON(目录: string, 文件名: string, 数据: unknown): void {
  fs.writeFileSync(path.join(目录, 文件名), JSON.stringify(数据, null, 2), 'utf8')
}

/** 基准侧的 IR 写作实现：把题目的自然语言要求交给流水线规划执行，并经过质检修复闭环后成文。 */
export class IR写作实现 extends 生成实现 {
  public readonly 名称 = 'ir-planned-pipeline'
  public readonly 说明 = '由模型从自然语言任务规划流水线节点，按图执行并经成文后质检修复闭环输出正文。'
  public override readonly 配置: IR写作基准配置
  private readonly 原始配置: IR写作基准配置

  public constructor(配置: IR写作基准配置) {
    super()
    this.原始配置 = 配置
    this.配置 = { ...配置, 模型: { ...配置.模型, apiKey: 配置.模型.apiKey === '' ? '' : '***' } }
  }

  public async 生成正文(输入: 生成输入): Promise<string> {
    let 运行器 = new 写作运行器(this.原始配置.模型, this.原始配置.选项)
    let 结果 = await 运行器.运行(输入.写作任务)
    if (输入.记录目录 !== undefined && 输入.记录目录.trim() !== '') {
      let 输出目录 = path.resolve(输入.记录目录)
      fs.mkdirSync(输出目录, { recursive: true })
      写入JSON(输出目录, 'execution-meta.json', {
        生成时间: new Date().toISOString(),
        模型: this.原始配置.模型.model,
        写作任务: 输入.写作任务,
        总耗时毫秒: 结果.总耗时毫秒,
        质检修复次数: 结果.质检修复次数,
        调用记录: 结果.调用记录,
      })
      fs.writeFileSync(path.join(输出目录, 'result.txt'), 结果.正文, 'utf8')
    }
    return 结果.正文
  }
}

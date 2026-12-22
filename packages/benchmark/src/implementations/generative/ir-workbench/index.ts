import { 写作运行器, 导出写作IR快照, type 写作选项, type 模型连接参数 } from '@lsby/writing-style-benchmark-ir-pipeline'
import fs from 'node:fs'
import path from 'node:path'
import { 生成实现, type 生成输入 } from '../../../base/generative.js'

export type IR写作基准配置 = { 模型: 模型连接参数; 选项?: 写作选项 | undefined }

function 写入JSON(目录: string, 文件名: string, 数据: unknown): void {
  fs.writeFileSync(path.join(目录, 文件名), JSON.stringify(数据, null, 2), 'utf8')
}

/** 基准侧的 IR 写作实现：只把题目的自然语言要求交给流水线，由模型规划发声者、理论与参数后执行成文。 */
export class IR写作实现 extends 生成实现 {
  public readonly 名称 = 'ir-planned-pipeline'
  public readonly 说明 = '由模型从自然语言任务规划理论流水线（发声者、理论、顺序与参数），检查后按图执行并成文。'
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
      写入JSON(输出目录, 'pipeline-plan.json', {
        任务摘要: 结果.任务摘要,
        发声者列表: 结果.发声者列表,
        思路列表: 结果.思路列表,
        流水线: 结果.流水线,
        修复列表: 结果.修复列表,
      })
      写入JSON(输出目录, 'final-ir.json', 导出写作IR快照(结果.最终IR))
      fs.writeFileSync(path.join(输出目录, 'render-prompt.txt'), 结果.成文提示, 'utf8')
      写入JSON(输出目录, 'content-model.json', 结果.最终IR.内容?.导出快照() ?? null)
      写入JSON(输出目录, 'narration-plan.json', 结果.最终IR.讲述?.导出快照() ?? null)
      写入JSON(输出目录, 'execution-meta.json', {
        生成时间: new Date().toISOString(),
        模型: this.原始配置.模型.model,
        写作任务: 输入.写作任务,
        总耗时毫秒: 结果.总耗时毫秒,
        节点记录: 结果.节点记录,
        操作轨迹: 结果.操作轨迹,
        调用记录: 结果.调用记录,
      })
      fs.writeFileSync(path.join(输出目录, 'result.txt'), 结果.正文, 'utf8')
    }
    return 结果.正文
  }
}

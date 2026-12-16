import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { 生成实现 } from '../implementations/generative/base.js'
import type { 写作题目 } from '../questions/question.js'
import { 加载数据集 } from './data/dataset.js'
import { 保存结果, type 基线记录 } from './evaluation/baseline.js'
import type { 生成评分器 } from './evaluation/generation-scoring.js'
import { 收集复现信息 } from './evaluation/provenance.js'
import { 评分解析错误 } from './evaluation/scoring-common.js'

export type 生成引擎配置 = { 题目: 写作题目; 实现: 生成实现; 评分器?: 生成评分器; 仓库目录?: string; 基线目录?: string }

export type 生成运行结果 = { 题号: string; 目录: string }

/** 显式执行单题生成并检查字数/格式约束；若传入生成评分器则顺带评分并写盘，否则不生成 evaluation.json。 */
export class 生成测试引擎 {
  public constructor(private readonly 配置: 生成引擎配置) {}

  public async 运行(): Promise<生成运行结果> {
    let 配置 = this.配置
    let 根目录 = 配置.仓库目录 ?? fileURLToPath(new URL('../../', import.meta.url))
    let 数据 = await 加载数据集(根目录)
    let 复现 = await 收集复现信息(数据, 配置.实现)
    let 基线目录 = 配置.基线目录 ?? path.join(根目录, 'baselines')
    await mkdir(基线目录, { recursive: true })

    let 时间戳 = Date.now()
    let 编号 = String(时间戳)
    let 目录 = path.join(基线目录, 编号)
    await mkdir(目录)
    let 题目数据 = 配置.题目.导出()
    let 跳过评分文件 = 配置.评分器 === undefined
    let 记录: 基线记录 = {
      目录,
      编号,
      时间戳,
      作者: null,
      题目: 题目数据,
      实现: 配置.实现.名称,
      答题API: null,
      评分API: 配置.评分器?.api配置 ?? null,
      状态: 'running',
      复现,
      跳过评分文件,
    }
    await 保存结果(记录)
    try {
      let 开始时间 = Date.now()
      let 正文 = await 配置.实现.生成正文({ 写作任务: 题目数据.input, 记录目录: 目录 })
      let 耗时秒 = (Date.now() - 开始时间) / 1000
      记录.作答 = {
        text: 正文,
        finishReason: 'stop',
        elapsedSeconds: 耗时秒,
        model: 配置.实现.名称,
        inputTextChars: [...题目数据.input].length,
        outputTextChars: [...正文].length,
      }
      记录.检查 = 配置.题目.检查(正文)
      await 保存结果(记录)

      if (配置.评分器 !== undefined) {
        let 评分结果 = await 配置.评分器.评分({
          实现名称: 配置.实现.名称,
          实现说明: 配置.实现.说明,
          风格设定: 配置.实现.配置 ?? null,
          题目: 题目数据,
          正文,
          字数: 记录.检查.字数,
        })
        记录.评分API = 评分结果.评分API
        记录.评分调用 = 评分结果.评分调用
        记录.评分消息指纹 = 评分结果.评分消息指纹
        记录.评分格式指纹 = 评分结果.评分格式指纹
        记录.评分 = 评分结果.评分
      }

      记录.状态 = 'complete'
      await 保存结果(记录)
      return { 题号: 题目数据.id, 目录 }
    } catch (错误) {
      if (错误 instanceof 评分解析错误) {
        记录.评分调用 = 错误.评分调用
        记录.评分消息指纹 = 错误.评分消息指纹
        记录.评分格式指纹 = 错误.评分格式指纹
      }
      记录.状态 = 'failed'
      记录.错误 = 错误 instanceof Error ? 错误.message : String(错误)
      await 保存结果(记录)
      throw 错误
    }
  }
}

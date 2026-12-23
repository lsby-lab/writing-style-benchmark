import {
  写作运行器,
  type 写作运行选项,
  type 写作进度快照,
  type 模型对话记录,
  type 模型连接参数,
} from '@lsby/writing-style-benchmark-ir-pipeline'
import fs from 'node:fs'
import path from 'node:path'
import { 主动实现, type 主动输入 } from '../../engine.js'

export type IR写作基准配置 = { 模型: 模型连接参数; 选项?: 写作运行选项 | undefined }

function 写入JSON(目录: string, 文件名: string, 数据: unknown): void {
  fs.writeFileSync(path.join(目录, 文件名), JSON.stringify(数据, null, 2), 'utf8')
}

function 转为安全文件名(文本: string): string {
  return 文本.replace(/[\\/:*?"<>|]/g, '-')
}

function 对话文件名(对话: 模型对话记录): string {
  let 序号前缀 = String(对话.序号).padStart(3, '0')
  return `${序号前缀}-${转为安全文件名(对话.阶段)}.md`
}

function 格式化对话Markdown(对话: 模型对话记录): string {
  let 角色标题: Record<string, string> = {
    system: '系统设定 (system)',
    user: '我们发送 (user)',
    assistant: 'AI 回复 (assistant)',
  }
  let 头部 = [
    `# ${String(对话.序号).padStart(3, '0')} - ${对话.阶段}（${对话.状态}）`,
    '',
    `- 开始时间：${对话.开始时间}`,
    `- 结束时间：${对话.结束时间 ?? '进行中'}`,
    `- 耗时：${(对话.总耗时毫秒 / 1000).toFixed(1)}s`,
    `- Token：输入 ${String(对话.输入token)} / 输出 ${String(对话.输出token)}`,
    '',
  ]
  let 正文块 = 对话.消息列表.flatMap((消息) => {
    let 标题 = 角色标题[消息.角色] ?? 消息.角色
    let 备注 = 消息.附加说明 === undefined ? '' : ` · ${消息.附加说明}`
    return [`## ${标题} [${消息.时间}]${备注}`, '', 消息.内容, '']
  })
  return [...头部, ...正文块].join('\n')
}

/** IR 写作流水线基准实现：把自然语言任务交给流水线规划执行，得到正文。 */
export class IR写作实现 extends 主动实现 {
  public override readonly 名称: string = 'ir-planned-pipeline'
  public override readonly 说明: string = '由模型从自然语言任务规划流水线节点，按图执行后输出正文。'
  public override readonly 配置: IR写作基准配置
  private readonly 原始配置: IR写作基准配置

  public constructor(配置: IR写作基准配置) {
    super()
    this.原始配置 = 配置
    this.配置 = { ...配置, 模型: { ...配置.模型, apiKey: 配置.模型.apiKey === '' ? '' : '***' } }
  }

  public override async 生成正文(输入: 主动输入): Promise<string> {
    let 运行器 = new 写作运行器(this.原始配置.模型, this.原始配置.选项)
    let 输出目录 = 输入.记录目录 !== undefined && 输入.记录目录.trim() !== '' ? path.resolve(输入.记录目录) : null
    let 对话目录 = 输出目录 !== null ? path.join(输出目录, 'conversations') : null
    let 节点目录 = 输出目录 !== null ? path.join(输出目录, 'nodes') : null
    if (对话目录 !== null && 节点目录 !== null) {
      fs.mkdirSync(对话目录, { recursive: true })
      fs.mkdirSync(节点目录, { recursive: true })
    }

    let 落盘快照 = (快照: 写作进度快照): void => {
      if (输出目录 === null || 对话目录 === null || 节点目录 === null) return
      if (快照.最新对话 !== undefined) {
        fs.writeFileSync(path.join(对话目录, 对话文件名(快照.最新对话)), 格式化对话Markdown(快照.最新对话), 'utf8')
      }
      if (快照.最新节点 !== undefined) {
        let { 序号, 名称 } = 快照.最新节点
        写入JSON(节点目录, `${String(序号).padStart(3, '0')}-${转为安全文件名(名称)}.json`, 快照.最新节点)
      }
      写入JSON(输出目录, 'execution-meta.json', {
        状态: 快照.状态,
        更新时间: new Date().toISOString(),
        模型: this.原始配置.模型.model,
        写作任务: 输入.写作任务,
        总耗时毫秒: 快照.总耗时毫秒,
        ...(快照.错误信息 === undefined ? {} : { 错误信息: 快照.错误信息 }),
        对话索引: 快照.对话列表.map((对话) => ({
          序号: 对话.序号,
          阶段: 对话.阶段,
          状态: 对话.状态,
          开始时间: 对话.开始时间,
          结束时间: 对话.结束时间,
          耗时毫秒: 对话.总耗时毫秒,
          输入token: 对话.输入token,
          输出token: 对话.输出token,
          消息数: 对话.消息列表.length,
          文件: `conversations/${对话文件名(对话)}`,
        })),
      })
      if (快照.当前IR !== null) {
        写入JSON(输出目录, 'ir-snapshot.json', 快照.当前IR)
      }
    }

    let 结果 = await 运行器.运行(输入.写作任务, 落盘快照)
    return 结果.正文
  }
}

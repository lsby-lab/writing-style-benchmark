import type { 作者资料, 题目数据 } from '../engine/data/dataset.js'

export type 参考输入 = { 作者: 作者资料; 写作任务: string }
export type 生成输入 = { 写作任务: string; 记录目录?: string | undefined; 题目?: 题目数据 }

/** API、MCP 和评分共用资料说明，不附加作者身份。 */
export function 构造参考文本(原文: string): string {
  return `参考文本：\n\n${原文}`
}

/** 所有参测方案的公共基类，仅保存身份与复现所需配置。 */
export abstract class 参测实现 {
  public abstract readonly 名称: string
  public abstract readonly 说明: string
  public readonly 配置?: unknown
}

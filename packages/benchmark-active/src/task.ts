export type 题目类型 = 'article' | 'rewrite' | 'dialogue'

export type 题目数据 = { id: string; title: string; kind: 题目类型; input: string; min: number; max: number }

export type 题目参数 = { 编号: string; 标题: string; 类型: 题目类型; 要求: string; 最少字数: number; 最多字数: number }

/** 写作题目包含稳定题号、任务内容和字数范围。 */
export class 写作题目 {
  private readonly 参数: 题目参数

  public constructor(参数: 题目参数) {
    for (let 值 of [参数.编号, 参数.标题, 参数.要求]) {
      if (值.trim().length === 0) throw new Error('题号、标题及要求不能为空')
    }
    if (!/^[A-Za-z0-9_-]+$/.test(参数.编号)) throw new Error('题号只能包含英文字母、数字、下划线及连字符')
    if (/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(参数.编号))
      throw new Error(`题号 ${参数.编号} 是 Windows 保留文件名，请使用其他编号`)
    if (!['article', 'rewrite', 'dialogue'].includes(参数.类型)) throw new Error('未知题目类型')
    if (
      !Number.isSafeInteger(参数.最少字数) ||
      !Number.isSafeInteger(参数.最多字数) ||
      参数.最少字数 < 1 ||
      参数.最多字数 < 参数.最少字数
    )
      throw new Error('题目字数范围无效')
    this.参数 = { ...参数 }
  }

  public 导出(): 题目数据 {
    let 题 = this.参数
    return { id: 题.编号, title: 题.标题, kind: 题.类型, input: 题.要求, min: 题.最少字数, max: 题.最多字数 }
  }
}

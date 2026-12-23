import type { z } from 'zod'
import {
  获得命题语义,
  遍历话语树,
  type 互动话步节点,
  type 写作IR,
  type 发声者,
  type 发声者类别,
  type 句子节点,
  type 小句节点,
  type 话语节点,
} from '../ir/ir.js'

export type 模型调用选项 = Readonly<{ 温度?: number; 最多轮次?: number }>

/** 受控 JSON 模型调用器：由运行时注入具体节点，节点本身不耦合底层 SDK。 */
export type 模型调用器 = Readonly<{
  调用JSON: <T>(
    阶段: string,
    系统提示: string,
    用户提示: string,
    schema: z.ZodType<T>,
    选项?: 模型调用选项,
  ) => Promise<T>
}>

export type 节点数据形态 = '自然语言' | '中间表示'

export type 节点端口声明 = Readonly<{ 形态: '自然语言' }> | Readonly<{ 形态: '中间表示'; 槽位: readonly string[] }>

/** 自然语言输入；文本是用户的话，稿件是单独给出的现成文字，没有时稿件可能就写在用户的话里。 */
export type 自然语言输入 = Readonly<{ 形态: '自然语言'; 文本: string; 稿件?: string | undefined }>

export type 节点输入 = 自然语言输入 | Readonly<{ 形态: '中间表示'; ir: 写作IR }>

export type 节点产出 = Readonly<{ 形态: '自然语言'; 文本: string }> | Readonly<{ 形态: '中间表示'; ir: 写作IR }>

/** 把现成稿件与用户的话拼成一份供模型阅读的文字。 */
export function 合成自然语言(输入: Readonly<{ 文本: string; 稿件?: string | undefined }>): string {
  return 输入.稿件 === undefined ? 输入.文本 : `## 现有稿件\n${输入.稿件}\n\n## 用户的话\n${输入.文本}`
}

/**
 * 流水线节点说明书描述一个节点的功能定位、适用情形以及输入输出端口契约。
 */
export type 节点说明书 = Readonly<{
  标识: string
  依据: string
  解决的问题: string
  适用情形: string
  输入: 节点端口声明
  输出: 节点端口声明
  /** 是否增删或包裹话语树中的节点；这类节点不能与改动同一部分的节点并行。 */
  改写结构?: boolean | undefined
  /** 参数「发声者名称」只能填这些类别的发声者；不填表示不限。 */
  适用发声者类别?: readonly 发声者类别[] | undefined
}>

/**
 * 流水线节点代表写作流水线有向无环图中的一个独立处理单元。
 * 里面包含节点的说明书元信息、经过校验的不可变参数、端口契约以及最大局部修复次数。
 * 可以通过它执行处理逻辑、自检产出质量并在失败时按约定次数自动进行局部修复。
 */
export abstract class 流水线节点<参数 = unknown> {
  public abstract readonly 说明书: 节点说明书
  public abstract readonly 最多修复次数: number
  protected readonly 参数: 参数

  public constructor(参数Schema: z.ZodType<参数>, 原始参数: unknown) {
    this.参数 = Object.freeze(参数Schema.parse(原始参数))
  }

  public 获得说明书(): 节点说明书 {
    return this.说明书
  }

  public 获得参数(): 参数 {
    return this.参数
  }

  /** 参数中带有「发声者名称」的节点只处理这一方的话；其余节点作用于全文，返回 null。 */
  public 获得作用发声者(): string | null {
    let 参数: unknown = this.参数
    if (typeof 参数 !== 'object' || 参数 === null || !('发声者名称' in 参数)) return null
    return typeof 参数.发声者名称 === 'string' ? 参数.发声者名称 : null
  }

  /** 按“实现 -> 检查 -> 有限次局部修复”的自治闭环运行本节点。 */
  public async 运行(输入: 节点输入): Promise<节点产出> {
    if (输入.形态 !== this.说明书.输入.形态) {
      throw new Error(`节点「${this.说明书.标识}」期望输入形态为「${this.说明书.输入.形态}」，实际收到「${输入.形态}」`)
    }
    let 产出 = await this.实现(输入)
    this.校验产出形态(产出)

    let 问题列表 = await this.检查(输入, 产出)
    for (let 轮 = 0; 问题列表.length > 0; 轮++) {
      if (轮 >= this.最多修复次数) {
        throw new Error(
          `节点「${this.说明书.标识}」在 ${String(this.最多修复次数)} 次修复后仍未通过检查：${问题列表.join('；')}`,
        )
      }
      产出 = await this.修复(输入, 产出, 问题列表)
      this.校验产出形态(产出)
      问题列表 = await this.检查(输入, 产出)
    }
    return 产出
  }

  protected 包装模型(模型: 模型调用器): 模型调用器 {
    return {
      调用JSON: <T>(
        阶段: string,
        系统提示: string,
        用户提示: string,
        schema: z.ZodType<T>,
        选项?: 模型调用选项,
      ): Promise<T> => {
        let 理论上下文 = `参考理论依据：${this.说明书.依据}\n本节点解决的问题：${this.说明书.解决的问题}`
        return 模型.调用JSON(阶段, `${系统提示}\n${理论上下文}`, 用户提示, schema, 选项)
      },
    }
  }

  protected abstract 实现(输入: 节点输入): Promise<节点产出>

  protected abstract 检查(输入: 节点输入, 产出: 节点产出): Promise<readonly string[]> | readonly string[]

  protected abstract 修复(输入: 节点输入, 上次产出: 节点产出, 问题列表: readonly string[]): Promise<节点产出>

  protected 要求自然语言(输入: 节点输入): string {
    if (输入.形态 !== '自然语言') {
      throw new Error(`节点「${this.说明书.标识}」期望自然语言输入`)
    }
    return 合成自然语言(输入)
  }

  protected 要求中间表示(输入: 节点输入): 写作IR {
    if (输入.形态 !== '中间表示') {
      throw new Error(`节点「${this.说明书.标识}」期望中间表示输入`)
    }
    return 输入.ir
  }

  protected 查找发声者(发声者们: readonly 发声者[], 名称: string): 发声者 {
    let 找到 = 发声者们.find((者) => 者.名称 === 名称)
    if (找到 === undefined) throw new Error(`节点「${this.说明书.标识}」找不到发声者：${名称}`)
    return 找到
  }

  protected 收集发声者话步(话语树: 话语节点, 发声者: 发声者): readonly 互动话步节点[] {
    let 话步们 = 遍历话语树(话语树, (节点): 节点 is 互动话步节点 => 节点.类型 === '互动话步')
    return Object.freeze(话步们.filter((话步) => 话步.发声者.名称 === 发声者.名称))
  }

  protected 收集话步句子(话步列表: readonly 互动话步节点[]): readonly 句子节点[] {
    let 结果: 句子节点[] = []
    let 访问 = (节点: 话语节点): void => {
      switch (节点.类型) {
        case '句子':
          结果.push(节点)
          break
        case '序列':
          for (let 子 of 节点.子节点) 访问(子)
          break
        case '修辞复合':
          访问(节点.核心)
          for (let 卫星 of 节点.卫星列表) 访问(卫星.节点)
          break
        case '场景':
          访问(节点.内容)
          break
        case '互动话步':
          break
      }
    }
    for (let 话步 of 话步列表) 访问(话步.内容)
    return Object.freeze(结果)
  }

  protected 收集句子小句(句子列表: readonly 句子节点[]): readonly 小句节点[] {
    let 结果: 小句节点[] = []
    let 收集从句 = (小句: 小句节点): void => {
      结果.push(小句)
      for (let 项 of Object.values(小句.论元实现表)) {
        if (项.定语修饰 !== undefined) 收集从句(项.定语修饰)
      }
      for (let 项 of 小句.附属从句 ?? []) 收集从句(项.从句)
    }
    for (let 句子 of 句子列表) {
      for (let 小句 of 句子.小句列表) 收集从句(小句)
    }
    return Object.freeze(结果)
  }

  protected 描述小句摘要(小句: 小句节点): string {
    let 语义 = 获得命题语义(小句.命题)
    let 论元们 = Object.entries(小句.论元实现表)
      .map(([角色, 实现]) => `${角色}=${实现.目标词 ?? 实现.实体.概念原型}`)
      .join(', ')
    let 谓词 = 小句.谓词实现.目标词 ?? 语义.谓词
    let 算子 = 小句.命题.算子.length === 0 ? '' : `[${小句.命题.算子.join(',')}]`
    let 主干 = `${算子}${谓词}(${论元们})`
    let 从句们 = (小句.附属从句 ?? []).map((项) => `${项.关系}:${this.描述小句摘要(项.从句)}`)
    return 从句们.length === 0 ? 主干 : `${主干} {${从句们.join('; ')}}`
  }

  protected 描述句子摘要(句子: 句子节点): string {
    if (句子.小句列表.length === 0) return 句子.附带文本 ?? '（无命题寒暄或叹词）'
    let 内容 = 句子.小句列表.map((小句) => this.描述小句摘要(小句)).join('；')
    return 句子.附带文本 === undefined ? 内容 : `${句子.附带文本}；${内容}`
  }

  protected 描述话语节点摘要(节点: 话语节点): string {
    switch (节点.类型) {
      case '句子':
        return this.描述句子摘要(节点)
      case '场景':
        return `[场景:${节点.说明}] ${this.描述话语节点摘要(节点.内容)}`
      case '序列':
        return 节点.子节点.map((子) => this.描述话语节点摘要(子)).join(' / ')
      case '互动话步':
        return `${节点.发声者.名称}→${节点.听话人?.名称 ?? '读者'}: ${this.描述话语节点摘要(节点.内容)}`
      case '修辞复合':
        return `${this.描述话语节点摘要(节点.核心)} [${节点.卫星列表.map((星) => `${星.关系}:${this.描述话语节点摘要(星.节点)}`).join('; ')}]`
    }
  }

  private 校验产出形态(产出: 节点产出): void {
    if (产出.形态 !== this.说明书.输出.形态) {
      throw new Error(`节点「${this.说明书.标识}」声明输出形态为「${this.说明书.输出.形态}」，实际产出「${产出.形态}」`)
    }
  }
}

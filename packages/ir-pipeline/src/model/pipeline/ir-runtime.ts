import { z } from 'zod'
import { 正文候选, 正文结构Schema } from '../ir/body-candidate.js'
import { 叠加IR, 导出IR快照, type 基础IR, type 完整IR } from '../ir/ir.js'
import { 规划错误 } from '../ir/plan-errors.js'
import type { 人设参数配置, 成文排版参数配置, 风格参数配置 } from '../runtime/config.js'
import { 评价与级差理论 } from '../theories/appraisal-theory.js'
import { 内容构建理论 } from '../theories/content-theory.js'
import { 话语组织理论 } from '../theories/discourse-theory.js'
import { 信息结构理论 } from '../theories/information-structure-theory.js'
import { 信息裁剪理论 } from '../theories/information-trimming-theory.js'
import { 词汇映射理论 } from '../theories/lexical-mapping-theory.js'
import { 礼貌策略理论 } from '../theories/politeness-theory.js'
import { 韵律封装理论 } from '../theories/prosody-theory.js'
import { 语域理论 } from '../theories/register-theory.js'
import { 修辞扩展理论 } from '../theories/rhetorical-expansion-theory.js'
import { 言语行为理论 } from '../theories/speech-act-theory.js'
import type { 模型调用器 } from '../theories/type/theory-types.js'
import { 构造基础IR } from './ir-planner.js'
import { 构造全篇正文提示 } from './pipeline-base.js'
import { 编译IR渲染清单 } from './render-manifest.js'
import { 编译渲染例句提示 } from './style-exemplars.js'
import { 查找理论条目, type 理论标识 } from './theory-catalog.js'
import { IR写作会话快照Schema, type IR写作会话快照, type 步骤说明书 } from './writing-session.js'

export type 步骤历史条目 = Readonly<{ 步骤索引: number; 步骤名称: string; 载荷: unknown }>

export type IR还原状态 = Readonly<{
  快照: IR写作会话快照
  当前IR: Partial<完整IR> & 基础IR
  步骤历史: readonly 步骤历史条目[]
  完整IR快照: unknown
  渲染清单: string | null
  正文: string | null
}>

export type 单步理论执行结果 =
  | Readonly<{
      状态: '等待输入'
      理论: 理论标识
      说明书: 步骤说明书
      提交: (载荷: unknown) => Promise<单步理论提交结果>
    }>
  | Readonly<{ 状态: '已完成'; 理论: 理论标识; 更新后快照: IR写作会话快照; 完整IR快照: unknown }>

export type 单步理论提交结果 =
  | Readonly<{ 状态: '校验失败'; 理论: 理论标识; 错误信息: string; 说明书: 步骤说明书 }>
  | Readonly<{ 状态: '已完成'; 理论: 理论标识; 更新后快照: IR写作会话快照; 完整IR快照: unknown }>

export type 独立渲染启动结果 = Readonly<{
  状态: '等待输入'
  渲染清单: string
  说明书: 步骤说明书
  提交: (载荷: unknown) => Promise<独立渲染提交结果>
}>

export type 独立渲染提交结果 =
  | Readonly<{ 状态: '校验失败'; 错误信息: string; 说明书: 步骤说明书 }>
  | Readonly<{ 状态: '已完成'; 正文: string; 更新后快照: IR写作会话快照 }>

function 格式化错误(错误: unknown): string {
  if (错误 instanceof 规划错误) return JSON.stringify(错误.问题列表, null, 2)
  return 错误 instanceof Error ? 错误.message : String(错误)
}

function 构造提示任务(写作任务: string, 题目类型: 'article' | 'rewrite' | 'dialogue'): string {
  if (题目类型 === 'rewrite') return `改写以下内容，保留原意：\n${写作任务}`
  return 写作任务
}

export function 应用载荷覆盖到快照(
  原始快照: IR写作会话快照,
  载荷覆盖?: Readonly<Record<number, unknown>>,
): IR写作会话快照 {
  let 快照 = IR写作会话快照Schema.parse(原始快照)
  if (载荷覆盖 === undefined) return 快照
  let 新载荷 = [...快照.已提交载荷列表]
  for (let [索引文本, 值] of Object.entries(载荷覆盖)) {
    let 索引 = Number(索引文本)
    if (!Number.isInteger(索引) || 索引 < 0) {
      throw new Error(`非法载荷覆盖索引：${索引文本}`)
    }
    if (索引 > 新载荷.length) {
      throw new Error(`载荷覆盖索引 ${索引} 越界：当前快照仅有 ${新载荷.length} 步载荷`)
    }
    新载荷[索引] = 值
  }
  return { ...快照, 已提交载荷列表: 新载荷 }
}

/** 确定性重放快照中的历史载荷，还原内存中完整的中间表示、步骤历史与渲染清单。 */
export async function 还原IR状态(原始快照: IR写作会话快照): Promise<IR还原状态> {
  let 快照 = IR写作会话快照Schema.parse(原始快照)
  let 提示任务 = 构造提示任务(快照.写作任务, 快照.题目类型)
  let 基础 = 构造基础IR({ 原始任务: 快照.写作任务, 提示任务, 题目类型: 快照.题目类型, 风格: 快照.风格 })
  let 步骤历史: 步骤历史条目[] = []
  let 当前IR: Partial<完整IR> & 基础IR = 基础
  let 游标 = 0
  let 渲染清单: string | null = null
  let 正文: string | null = null

  let 消费模型: 模型调用器 = {
    调用JSON: <T>(阶段: string, _系统: string, _用户: string, schema: z.ZodType<T>): Promise<T> => {
      if (游标 >= 快照.已提交载荷列表.length) {
        throw new Error('__STOP_REPLAY__')
      }
      let 载荷 = 快照.已提交载荷列表[游标]
      let 当前索引 = 游标
      游标 += 1
      let 解析值 = schema.parse(载荷)
      步骤历史.push({ 步骤索引: 当前索引, 步骤名称: 阶段, 载荷 })
      return Promise.resolve(解析值)
    },
  }

  let 人设 = 快照.风格.人设
  let 理论 = 快照.风格.理论

  try {
    let ir1 = 叠加IR(当前IR, await new 内容构建理论({ 模型: 消费模型, 参数: 理论.内容 }).应用(当前IR))
    当前IR = ir1
    let ir2 = 叠加IR(ir1, await new 语域理论({ 参数: 理论.语域 }).应用(ir1))
    当前IR = ir2
    let ir3 = 叠加IR(ir2, await new 话语组织理论({ 人设, 模型: 消费模型, 参数: 理论.话语 }).应用(ir2))
    当前IR = ir3
    let ir4 = 叠加IR(ir3, await new 礼貌策略理论({ 人设, 模型: 消费模型, 参数: 理论.礼貌 }).应用(ir3))
    当前IR = ir4
    let ir5 = 叠加IR(ir4, await new 言语行为理论({ 人设, 模型: 消费模型, 参数: 理论.行为 }).应用(ir4))
    当前IR = ir5
    let ir6 = 叠加IR(ir5, await new 评价与级差理论({ 人设, 模型: 消费模型, 参数: 理论.评价 }).应用(ir5))
    当前IR = ir6
    let ir7 = 叠加IR(ir6, await new 信息裁剪理论({ 人设, 模型: 消费模型, 参数: 理论.裁剪 }).应用(ir6))
    当前IR = ir7
    let ir8 = 叠加IR(ir7, await new 修辞扩展理论({ 人设, 模型: 消费模型, 参数: 理论.扩展 }).应用(ir7))
    当前IR = ir8
    let ir9 = 叠加IR(ir8, await new 信息结构理论({ 人设, 模型: 消费模型, 参数: 理论.结构 }).应用(ir8))
    当前IR = ir9
    let ir10 = 叠加IR(ir9, await new 词汇映射理论({ 人设, 模型: 消费模型, 参数: 理论.词汇 }).应用(ir9))
    当前IR = ir10
    let 最终IR = 叠加IR(ir10, await new 韵律封装理论({ 人设, 模型: 消费模型, 参数: 理论.韵律 }).应用(ir10))
    当前IR = 最终IR

    渲染清单 = 编译IR渲染清单(最终IR, 快照.风格)
    if (游标 < 快照.已提交载荷列表.length) {
      let 例句提示 = 编译渲染例句提示(快照.风格)
      let 结构 = await 消费模型.调用JSON(
        '整篇正文直出',
        '你是受限表层写作者，依据固定内容与话语计划完成自然的中文作品。',
        构造全篇正文提示(渲染清单, 提示任务, 快照.风格, 例句提示),
        正文结构Schema,
      )
      正文 = new 正文候选({
        结构,
        话语: 最终IR.话语,
        题目类型: 快照.题目类型,
        输出标题: 快照.风格.成文排版.输出标题,
        段落分隔符: 快照.风格.成文排版.段落分隔符,
      }).获得正文()
    }
  } catch (错误) {
    if (!(错误 instanceof Error && 错误.message === '__STOP_REPLAY__')) {
      throw 错误
    }
  }

  return { 快照, 当前IR, 步骤历史, 完整IR快照: 导出IR快照(当前IR), 渲染清单, 正文 }
}

function 断言依赖字段<T>(值: T | undefined, 依赖名: string, 理论名: string): T {
  if (值 === undefined) {
    throw new Error(`无法独立执行「${理论名}」：当前中间表示缺少前置依赖「${依赖名}」`)
  }
  return 值
}

async function 执行理论挂起(
  回调: (模型: 模型调用器) => Promise<unknown>,
): Promise<{ 说明书: 步骤说明书; 完成校验与提交: (载荷: unknown) => Promise<void> }> {
  let 盒子: {
    说明书: 步骤说明书 | null
    验证: ((载荷: unknown) => unknown) | null
    解决: ((值: unknown) => void) | null
    失败错误: Error | null
    通知: (() => void) | null
  } = { 说明书: null, 验证: null, 解决: null, 失败错误: null, 通知: null }

  let 单步模型: 模型调用器 = {
    调用JSON: <T>(阶段: string, 系统提示: string, 用户提示: string, schema: z.ZodType<T>): Promise<T> => {
      return new Promise<T>((resolve) => {
        盒子.说明书 = { 步骤: 阶段, 系统提示, 用户提示, jsonSchema: z.toJSONSchema(schema, { io: 'input' }) }
        盒子.验证 = (载荷: unknown): T => schema.parse(载荷)
        盒子.解决 = (解析值: unknown): void => resolve(解析值 as T)
        盒子.通知?.()
      })
    },
  }

  let 执行Promise = 回调(单步模型)
  void 执行Promise.catch((错误: unknown) => {
    盒子.失败错误 = 错误 instanceof Error ? 错误 : new Error(String(错误))
    盒子.通知?.()
  })

  if (盒子.说明书 === null && 盒子.失败错误 === null) {
    await new Promise<void>((resolve) => {
      盒子.通知 = resolve
    })
  }
  if (盒子.失败错误 !== null) throw 盒子.失败错误
  if (盒子.说明书 === null || 盒子.验证 === null || 盒子.解决 === null) {
    throw new Error('单步理论未触发模型调用')
  }

  let 说明书 = 盒子.说明书
  let 验证 = 盒子.验证
  let 解决 = 盒子.解决
  return {
    说明书,
    完成校验与提交: async (载荷: unknown): Promise<void> => {
      let 解析值 = 验证(载荷)
      解决(解析值)
      await 执行Promise
    },
  }
}

function 写入槽位载荷(原列表: readonly unknown[], 槽位索引: number, 新载荷: unknown): unknown[] {
  if (槽位索引 > 原列表.length) {
    throw new Error(`无法写入槽位 ${槽位索引}：当前快照仅有 ${原列表.length} 步载荷`)
  }
  let 副本 = [...原列表]
  副本[槽位索引] = 新载荷
  return 副本
}

/**
 * 基于已有中间表示快照独立调用单个语言学理论，产出更新后的快照与 IR。
 */
export async function 启动单步理论调用(输入: {
  基础快照: IR写作会话快照
  理论: 理论标识
  临时人设?: Partial<人设参数配置> | undefined
  临时理论参数?: Record<string, unknown> | undefined
  载荷覆盖?: Readonly<Record<number, unknown>> | undefined
}): Promise<单步理论执行结果> {
  let 预处理快照 = 应用载荷覆盖到快照(输入.基础快照, 输入.载荷覆盖)
  let 还原 = await 还原IR状态(预处理快照)
  let 条目 = 查找理论条目(输入.理论)
  let 合并风格: 风格参数配置 = { ...预处理快照.风格, 人设: { ...预处理快照.风格.人设, ...(输入.临时人设 ?? {}) } }
  let 当前IR = 还原.当前IR

  let 构造参数 = <T>(schema: z.ZodType<T>, 原参数: T): T => {
    if (输入.临时理论参数 === undefined) return 原参数
    return schema.parse({ ...原参数, ...输入.临时理论参数 })
  }

  if (输入.理论 === '语域') {
    let 新参数 = 构造参数(语域理论.参数Schema, 合并风格.理论.语域)
    let 新风格: 风格参数配置 = { ...合并风格, 理论: { ...合并风格.理论, 语域: 新参数 } }
    let 内容 = 断言依赖字段(当前IR.内容, '内容', 条目.名称)
    await new 语域理论({ 参数: 新参数 }).应用({ 内容 })
    let 更新后快照: IR写作会话快照 = { ...预处理快照, 风格: 新风格 }
    let 新还原 = await 还原IR状态(更新后快照)
    return { 状态: '已完成', 理论: '语域', 更新后快照, 完整IR快照: 新还原.完整IR快照 }
  }

  let 执行回调 = async (模型: 模型调用器): Promise<风格参数配置> => {
    switch (输入.理论) {
      case '语域': {
        throw new Error('语域理论为纯确定性理论，不应进入模型挂起分支')
      }
      case '内容': {
        let 新参数 = 构造参数(内容构建理论.参数Schema, 合并风格.理论.内容)
        await new 内容构建理论({ 模型, 参数: 新参数 }).应用({ 提示任务: 当前IR.提示任务, 题目类型: 当前IR.题目类型 })
        return { ...合并风格, 理论: { ...合并风格.理论, 内容: 新参数 } }
      }
      case '话语': {
        let 新参数 = 构造参数(话语组织理论.参数Schema, 合并风格.理论.话语)
        let 内容 = 断言依赖字段(当前IR.内容, '内容', 条目.名称)
        await new 话语组织理论({ 人设: 合并风格.人设, 模型, 参数: 新参数 }).应用({ 提示任务: 当前IR.提示任务, 内容 })
        return { ...合并风格, 理论: { ...合并风格.理论, 话语: 新参数 } }
      }
      case '礼貌': {
        let 新参数 = 构造参数(礼貌策略理论.参数Schema, 合并风格.理论.礼貌)
        let 语域 = 断言依赖字段(当前IR.语域, '语域', 条目.名称)
        let 内容 = 断言依赖字段(当前IR.内容, '内容', 条目.名称)
        let 话语 = 断言依赖字段(当前IR.话语, '话语', 条目.名称)
        await new 礼貌策略理论({ 人设: 合并风格.人设, 模型, 参数: 新参数 }).应用({
          人设: 当前IR.人设,
          语域,
          内容,
          话语,
        })
        return { ...合并风格, 理论: { ...合并风格.理论, 礼貌: 新参数 } }
      }
      case '行为': {
        let 新参数 = 构造参数(言语行为理论.参数Schema, 合并风格.理论.行为)
        let 语域 = 断言依赖字段(当前IR.语域, '语域', 条目.名称)
        let 内容 = 断言依赖字段(当前IR.内容, '内容', 条目.名称)
        let 话语 = 断言依赖字段(当前IR.话语, '话语', 条目.名称)
        let 礼貌策略 = 断言依赖字段(当前IR.礼貌策略, '礼貌策略', 条目.名称)
        await new 言语行为理论({ 人设: 合并风格.人设, 模型, 参数: 新参数 }).应用({
          人设: 当前IR.人设,
          语域,
          内容,
          话语,
          礼貌策略,
        })
        return { ...合并风格, 理论: { ...合并风格.理论, 行为: 新参数 } }
      }
      case '评价': {
        let 新参数 = 构造参数(评价与级差理论.参数Schema, 合并风格.理论.评价)
        let 语域 = 断言依赖字段(当前IR.语域, '语域', 条目.名称)
        let 内容 = 断言依赖字段(当前IR.内容, '内容', 条目.名称)
        let 话语 = 断言依赖字段(当前IR.话语, '话语', 条目.名称)
        let 礼貌策略 = 断言依赖字段(当前IR.礼貌策略, '礼貌策略', 条目.名称)
        let 言语行为 = 断言依赖字段(当前IR.言语行为, '言语行为', 条目.名称)
        await new 评价与级差理论({ 人设: 合并风格.人设, 模型, 参数: 新参数 }).应用({
          人设: 当前IR.人设,
          语域,
          内容,
          话语,
          礼貌策略,
          言语行为,
        })
        return { ...合并风格, 理论: { ...合并风格.理论, 评价: 新参数 } }
      }
      case '裁剪': {
        let 新参数 = 构造参数(信息裁剪理论.参数Schema, 合并风格.理论.裁剪)
        let 内容 = 断言依赖字段(当前IR.内容, '内容', 条目.名称)
        let 话语 = 断言依赖字段(当前IR.话语, '话语', 条目.名称)
        let 言语行为 = 断言依赖字段(当前IR.言语行为, '言语行为', 条目.名称)
        await new 信息裁剪理论({ 人设: 合并风格.人设, 模型, 参数: 新参数 }).应用({ 内容, 话语, 言语行为 })
        return { ...合并风格, 理论: { ...合并风格.理论, 裁剪: 新参数 } }
      }
      case '扩展': {
        let 新参数 = 构造参数(修辞扩展理论.参数Schema, 合并风格.理论.扩展)
        let 内容 = 断言依赖字段(当前IR.内容, '内容', 条目.名称)
        let 话语 = 断言依赖字段(当前IR.话语, '话语', 条目.名称)
        let 信息裁剪 = 断言依赖字段(当前IR.信息裁剪, '信息裁剪', 条目.名称)
        await new 修辞扩展理论({ 人设: 合并风格.人设, 模型, 参数: 新参数 }).应用({ 内容, 话语, 信息裁剪 })
        return { ...合并风格, 理论: { ...合并风格.理论, 扩展: 新参数 } }
      }
      case '结构': {
        let 新参数 = 构造参数(信息结构理论.参数Schema, 合并风格.理论.结构)
        let 内容 = 断言依赖字段(当前IR.内容, '内容', 条目.名称)
        let 话语 = 断言依赖字段(当前IR.话语, '话语', 条目.名称)
        await new 信息结构理论({ 人设: 合并风格.人设, 模型, 参数: 新参数 }).应用({ 内容, 话语 })
        return { ...合并风格, 理论: { ...合并风格.理论, 结构: 新参数 } }
      }
      case '词汇': {
        let 新参数 = 构造参数(词汇映射理论.参数Schema, 合并风格.理论.词汇)
        let 语域 = 断言依赖字段(当前IR.语域, '语域', 条目.名称)
        let 内容 = 断言依赖字段(当前IR.内容, '内容', 条目.名称)
        let 话语 = 断言依赖字段(当前IR.话语, '话语', 条目.名称)
        let 礼貌策略 = 断言依赖字段(当前IR.礼貌策略, '礼貌策略', 条目.名称)
        let 评价策略 = 断言依赖字段(当前IR.评价策略, '评价策略', 条目.名称)
        let 信息裁剪 = 断言依赖字段(当前IR.信息裁剪, '信息裁剪', 条目.名称)
        await new 词汇映射理论({ 人设: 合并风格.人设, 模型, 参数: 新参数 }).应用({
          人设: 当前IR.人设,
          语域,
          内容,
          话语,
          礼貌策略,
          评价策略,
          信息裁剪,
        })
        return { ...合并风格, 理论: { ...合并风格.理论, 词汇: 新参数 } }
      }
      case '韵律': {
        let 新参数 = 构造参数(韵律封装理论.参数Schema, 合并风格.理论.韵律)
        let 语域 = 断言依赖字段(当前IR.语域, '语域', 条目.名称)
        let 话语 = 断言依赖字段(当前IR.话语, '话语', 条目.名称)
        let 言语行为 = 断言依赖字段(当前IR.言语行为, '言语行为', 条目.名称)
        let 评价策略 = 断言依赖字段(当前IR.评价策略, '评价策略', 条目.名称)
        let 信息裁剪 = 断言依赖字段(当前IR.信息裁剪, '信息裁剪', 条目.名称)
        let 修辞扩展 = 断言依赖字段(当前IR.修辞扩展, '修辞扩展', 条目.名称)
        let 信息结构 = 断言依赖字段(当前IR.信息结构, '信息结构', 条目.名称)
        let 词汇映射 = 断言依赖字段(当前IR.词汇映射, '词汇映射', 条目.名称)
        await new 韵律封装理论({ 人设: 合并风格.人设, 模型, 参数: 新参数 }).应用({
          语域,
          话语,
          言语行为,
          评价策略,
          信息裁剪,
          修辞扩展,
          信息结构,
          词汇映射,
        })
        return { ...合并风格, 理论: { ...合并风格.理论, 韵律: 新参数 } }
      }
    }
  }

  let 更新后风格: 风格参数配置 = 合并风格
  let { 说明书, 完成校验与提交 } = await 执行理论挂起(async (模型) => {
    更新后风格 = await 执行回调(模型)
  })
  let 槽位 = 条目.载荷槽位索引
  if (槽位 === null) {
    throw new Error(`理论「${输入.理论}」缺少载荷槽位索引`)
  }

  return {
    状态: '等待输入',
    理论: 输入.理论,
    说明书,
    提交: async (载荷: unknown): Promise<单步理论提交结果> => {
      try {
        await 完成校验与提交(载荷)
        let 新载荷列表 = 写入槽位载荷(预处理快照.已提交载荷列表, 槽位, 载荷)
        let 更新后快照: IR写作会话快照 = { ...预处理快照, 风格: 更新后风格, 已提交载荷列表: 新载荷列表 }
        let 新还原 = await 还原IR状态(更新后快照)
        return { 状态: '已完成', 理论: 输入.理论, 更新后快照, 完整IR快照: 新还原.完整IR快照 }
      } catch (错误) {
        return { 状态: '校验失败', 理论: 输入.理论, 错误信息: 格式化错误(错误), 说明书 }
      }
    },
  }
}

/** 基于已有完整 IR 快照独立启动最终成文渲染。 */
export async function 启动独立渲染(输入: {
  基础快照: IR写作会话快照
  临时人设?: Partial<人设参数配置> | undefined
  临时成文排版?: Partial<成文排版参数配置> | undefined
  临时风格例句?: string[] | undefined
  载荷覆盖?: Readonly<Record<number, unknown>> | undefined
}): Promise<独立渲染启动结果> {
  let 预处理快照 = 应用载荷覆盖到快照(输入.基础快照, 输入.载荷覆盖)
  let 还原 = await 还原IR状态(预处理快照)
  let 当前IR = 还原.当前IR
  let 完整IR视图: 完整IR = {
    原始任务: 当前IR.原始任务,
    提示任务: 当前IR.提示任务,
    题目类型: 当前IR.题目类型,
    人设: 当前IR.人设,
    内容: 断言依赖字段(当前IR.内容, '内容', '整篇正文直出'),
    语域: 断言依赖字段(当前IR.语域, '语域', '整篇正文直出'),
    话语: 断言依赖字段(当前IR.话语, '话语', '整篇正文直出'),
    礼貌策略: 断言依赖字段(当前IR.礼貌策略, '礼貌策略', '整篇正文直出'),
    言语行为: 断言依赖字段(当前IR.言语行为, '言语行为', '整篇正文直出'),
    评价策略: 断言依赖字段(当前IR.评价策略, '评价策略', '整篇正文直出'),
    信息裁剪: 断言依赖字段(当前IR.信息裁剪, '信息裁剪', '整篇正文直出'),
    修辞扩展: 断言依赖字段(当前IR.修辞扩展, '修辞扩展', '整篇正文直出'),
    信息结构: 断言依赖字段(当前IR.信息结构, '信息结构', '整篇正文直出'),
    词汇映射: 断言依赖字段(当前IR.词汇映射, '词汇映射', '整篇正文直出'),
    韵律封装: 断言依赖字段(当前IR.韵律封装, '韵律封装', '整篇正文直出'),
  }

  let 合并风格: 风格参数配置 = {
    ...预处理快照.风格,
    人设: { ...预处理快照.风格.人设, ...(输入.临时人设 ?? {}) },
    成文排版: { ...预处理快照.风格.成文排版, ...(输入.临时成文排版 ?? {}) },
    风格例句: 输入.临时风格例句 ?? 预处理快照.风格.风格例句,
  }
  let 渲染清单 = 编译IR渲染清单(完整IR视图, 合并风格)
  let 例句提示 = 编译渲染例句提示(合并风格)
  let 系统提示 = '你是受限表层写作者，依据固定内容与话语计划完成自然的中文作品。'
  let 用户提示 = 构造全篇正文提示(渲染清单, 当前IR.提示任务, 合并风格, 例句提示)
  let 说明书: 步骤说明书 = {
    步骤: '整篇正文直出',
    系统提示,
    用户提示,
    jsonSchema: z.toJSONSchema(正文结构Schema, { io: 'input' }),
  }

  return {
    状态: '等待输入',
    渲染清单,
    说明书,
    提交: async (载荷: unknown): Promise<独立渲染提交结果> => {
      try {
        let 结构 = 正文结构Schema.parse(载荷)
        let 正文 = new 正文候选({
          结构,
          话语: 完整IR视图.话语,
          题目类型: 预处理快照.题目类型,
          输出标题: 合并风格.成文排版.输出标题,
          段落分隔符: 合并风格.成文排版.段落分隔符,
        }).获得正文()
        let 新载荷列表 = 写入槽位载荷(预处理快照.已提交载荷列表, 10, 载荷)
        let 更新后快照: IR写作会话快照 = { ...预处理快照, 风格: 合并风格, 已提交载荷列表: 新载荷列表 }
        return { 状态: '已完成', 正文, 更新后快照 }
      } catch (错误) {
        return { 状态: '校验失败', 错误信息: 格式化错误(错误), 说明书 }
      }
    },
  }
}

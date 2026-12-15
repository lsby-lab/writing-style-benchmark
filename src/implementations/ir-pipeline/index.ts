import { 语言形式生成目标, 语言形式透镜, 默认禁用AI腔模式, type 句长倾向 } from '@lsby/lens-box-language-form-lens'
import OpenAI from 'openai'
import { z } from 'zod'
import { 生成实现, type 生成输入 } from '../base.js'
import {
  命题图传输Schema,
  水合真值命题图,
  type 信息裁剪注解,
  type 原子命题,
  type 形式化IR,
  type 礼貌策略注解,
  type 言语行为注解,
  type 词汇映射注解,
  type 话语实体,
  type 韵律封装注解,
} from './ir.js'
import { 执行注解流水线, 编译IR渲染清单, type 通用注解节点 } from './pipeline.js'

export type IR流水线模型配置 = { 地址: string; 密钥: string; 模型: string; 是否支持函数调用?: boolean | undefined }

export type 风格参数配置 = {
  角色名称?: string | undefined
  句长倾向: 句长倾向
  典型句长区间: [number, number]
  偏好结尾标点: '。' | '.' | '？' | '！' | '……' | ''
  心理与姿态描述: string
  权力差: number
  社交距离: number
  听话人称呼?: string | undefined
  句首挂件池?: string[] | undefined
  句尾助词池?: string[] | undefined
  禁用模式?: string[] | undefined
}

export type 流水线调试详情 = {
  传输命题图: unknown
  语用决策: unknown
  渲染清单: string
  候选评估列表: Array<{ 序号: number; 正文: string; 总分: number; 命中项: string[]; 偏离项: string[] }>
}

export type IR流水线配置 = {
  模型?: IR流水线模型配置 | undefined
  候选数量?: number | undefined
  风格参数?: 风格参数配置 | undefined
  调试回调?: ((详情: 流水线调试详情) => void) | undefined
}

let 默认模型配置: IR流水线模型配置 = {
  地址: 'http://127.0.0.1:11434/v1',
  密钥: 'ollama',
  模型: 'gpt-oss-20b',
  是否支持函数调用: true,
}

let 默认风格参数: 风格参数配置 = {
  角色名称: '冷静观察者',
  句长倾向: '短句为主',
  典型句长区间: [8, 18],
  偏好结尾标点: '。',
  心理与姿态描述: '冷静克制、不绕弯子、不煽情、厌恶空洞排比和鸡汤总结，像一个清醒的观察者在记笔记',
  权力差: 0.2,
  社交距离: 0.6,
  禁用模式: [...默认禁用AI腔模式],
}

let 批量语用决策Schema = z.object({
  命题决策: z.array(
    z.object({
      命题key: z.string().trim().min(1),
      保留该命题: z.boolean(),
      省略题元列表: z.array(z.enum(['施事', '受事', '与事', '工具', '处所', '原因', '目标'])),
      面子威胁度: z.enum(['低', '中', '高']),
      礼貌策略: z.enum(['直接无缓冲', '正礼貌拉近', '负礼貌退让', '隐晦暗示', '嘴硬缓冲']),
      言语行为: z.enum(['断言', '质问', '祈使', '感叹', '反讽']),
      情绪强度: z.number().min(0).max(1),
      谓词目标词: z.string().nullable(),
      实体词替换: z.array(z.object({ 原概念: z.string(), 目标词: z.string() })),
    }),
  ),
})

function 选取情绪挂件(
  池: readonly string[] | undefined,
  言语行为: 言语行为注解 | undefined,
  序号: number,
  是否句首: boolean,
): string | null {
  if (池 === undefined || 池.length === 0) return null
  if (言语行为 === undefined) return null
  if (是否句首) {
    let 允许前摇 =
      言语行为.行为 === '质问' ||
      言语行为.行为 === '感叹' ||
      言语行为.行为 === '反讽' ||
      (言语行为.行为 === '断言' && 言语行为.确定度 >= 0.65)
    if (允许前摇 === false) return null
    return 池[序号 % 池.length] ?? null
  }
  if (序号 % 4 !== 1) return null
  return 池[Math.floor(序号 / 4) % 池.length] ?? null
}

export class IR流水线实现 extends 生成实现 {
  public readonly 名称 = 'ir-pipeline'
  public readonly 说明 =
    '无参考独立生成方案：将意图形式化为真值命题图，再经可插拔语用/风格注解流水线与形式透镜筛选生成正文。'
  public override readonly 配置: IR流水线配置

  private readonly 形式透镜 = new 语言形式透镜()

  public constructor(配置: IR流水线配置 = {}) {
    super()
    this.配置 = 配置
  }

  private async 调用JSON<T>(
    客户端: OpenAI,
    模型: string,
    系统提示: string,
    用户提示: string,
    schema: z.ZodType<T>,
  ): Promise<T> {
    let 消息列表: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: `${系统提示}\n请严格只输出合法 JSON，不要包含 Markdown 代码块或多余解释。` },
      { role: 'user', content: 用户提示 },
    ]
    let 最后错误: unknown = null
    for (let 尝试 = 0; 尝试 < 3; 尝试++) {
      let 响应 = await 客户端.chat.completions.create({ model: 模型, temperature: 0.3, messages: 消息列表 })
      let 文本 = 响应.choices[0]?.message.content?.trim() ?? ''
      let 清理 = 文本
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/, '')
        .trim()
      try {
        return schema.parse(JSON.parse(清理))
      } catch (错误) {
        最后错误 = 错误
        消息列表.push({ role: 'assistant', content: 文本 })
        消息列表.push({
          role: 'user',
          content: `JSON 校验失败，请严格按 schema 修复后重新输出纯 JSON：\n${错误 instanceof Error ? 错误.message : String(错误)}`,
        })
      }
    }
    throw 最后错误 instanceof Error ? 最后错误 : new Error(String(最后错误))
  }

  public async 生成正文(输入: 生成输入): Promise<string> {
    let 模型配置 = this.配置.模型 ?? 默认模型配置
    let 风格 = this.配置.风格参数 ?? 默认风格参数
    let 客户端 = new OpenAI({ apiKey: 模型配置.密钥, baseURL: 模型配置.地址 })
    let 语言形式目标 = new 语言形式生成目标({
      句长倾向: 风格.句长倾向,
      ...(风格.禁用模式 !== undefined ? { 禁用模式: 风格.禁用模式 } : {}),
    })

    // Phase 1：先产出无文风、只管逻辑内容的真值命题图
    let 传输命题图 = await this.调用JSON(
      客户端,
      模型配置.模型,
      '你是一个形式语义规划器。只输出完成写作任务所需的客观命题图，严禁加入任何文风修辞、空洞比喻、感叹或鸡汤升华。',
      [
        `写作任务：${输入.写作任务}`,
        '请将完成该任务要表达的核心意思拆解为 10~14 个具体、平铺直叙的原子命题（JSON 结构：实体列表[{key,概念原型,实体类别}], 命题列表[{key,谓词,论元:[{角色,实体key}],极性,时体}], 修辞边列表[{源key,目标key,关系}]）。',
        '重要要求：不要围绕同一个抽象名词来回打转！请把主题落到 2~3 个具体的生活动作、物象或场景切片上（例如写信停笔、画幅留空、谈话沉默等），让命题有推进层次。',
        '实体类别仅限：人称|事物|抽象概念|事件；题元角色仅限：施事|受事|与事|工具|处所|原因|目标；极性仅限：肯定|否定|可能|必然|反事实；时体仅限：已然|进行|未然|恒常|习惯重复；关系仅限：因果|条件|转折|让步|背景|并列|递进。',
      ].join('\n'),
      命题图传输Schema,
    )

    let { 语义核, 命题反查key } = 水合真值命题图(传输命题图)
    let 说话人: 话语实体 = { 概念原型: 风格.角色名称 ?? '说话人', 实体类别: '人称' }
    let 听话人: 话语实体 = { 概念原型: 风格.听话人称呼 ?? '读者', 实体类别: '人称' }

    let 初始IR: 形式化IR = {
      语境: {
        语场话题: 输入.写作任务.slice(0, 60),
        语式媒介: 输入.写作任务.includes('对话') ? '即时对话' : '正式长文',
        说话人,
        听话人,
        权力差: 风格.权力差,
        社交距离: 风格.社交距离,
      },
      语义核,
      命题注解: new Map(),
    }

    // Phase 2：通过结构化语用决策与独立护栏节点填充注解槽
    let 命题摘要 = 语义核.命题列表
      .map(
        (命题) =>
          `${命题反查key.get(命题) ?? 'p'}: ${命题.谓词}(${Object.values(命题.论元表)
            .map((x) => x.概念原型)
            .join(',')})`,
      )
      .join('\n')

    let 语用决策 = await this.调用JSON(
      客户端,
      模型配置.模型,
      '你是语用学与风格决策器。只输出各命题的结构化注解参数，不要输出正文句子。',
      [
        `目标角色心理与姿态：${风格.心理与姿态描述}`,
        `权力差=${风格.权力差}，社交距离=${风格.社交距离}，典型句长=${风格.典型句长区间[0]}~${风格.典型句长区间[1]} 字`,
        ...(风格.听话人称呼 !== undefined ? [`对听话人的称呼倾向：${风格.听话人称呼}`] : []),
        '待注解命题列表：',
        命题摘要,
        '注解要求：',
        '1. 实体词替换和谓词目标词要把生硬的书面概念换成符合该角色口吻的自然日常词（不要全都原封不动照抄）。',
        '2. 连续出现的相同施事，请在后续命题的 省略题元列表 中省略 "施事"；显而易见的过渡因果可把 保留该命题 设为 false 制造留白。',
        '3. 结合心理画像与命题逻辑，在合适处选用质问、感叹、祈使或反讽，不要全部千篇一律填断言。',
        '请输出 JSON：{"命题决策": [{命题key, 保留该命题, 省略题元列表, 面子威胁度, 礼貌策略, 言语行为, 情绪强度, 谓词目标词, 实体词替换:[{原概念, 目标词}]}]}。',
      ].join('\n'),
      批量语用决策Schema,
    )

    let 决策按命题 = new Map<string, (typeof 语用决策.命题决策)[number]>()
    for (let 项 of 语用决策.命题决策) 决策按命题.set(项.命题key, 项)

    let 节点列表: 通用注解节点[] = [
      {
        节点id: '礼貌策略节点',
        读取槽位: [],
        写入槽位: '礼貌策略',
        执行: (): Map<原子命题, 礼貌策略注解> => {
          let 结果 = new Map<原子命题, 礼貌策略注解>()
          for (let 命题 of 语义核.命题列表) {
            let key = 命题反查key.get(命题) ?? ''
            let 项 = 决策按命题.get(key)
            结果.set(命题, { 面子威胁度: 项?.面子威胁度 ?? '低', 策略: 项?.礼貌策略 ?? '直接无缓冲' })
          }
          return 结果
        },
      },
      {
        节点id: '言语行为节点',
        读取槽位: ['礼貌策略'],
        写入槽位: '言语行为',
        执行: (): Map<原子命题, 言语行为注解> => {
          let 结果 = new Map<原子命题, 言语行为注解>()
          for (let 命题 of 语义核.命题列表) {
            let key = 命题反查key.get(命题) ?? ''
            let 项 = 决策按命题.get(key)
            let 行为 = 项?.言语行为 ?? '断言'
            let 强度 = 项?.情绪强度 ?? 0.5
            switch (行为) {
              case '断言':
                结果.set(命题, { 行为: '断言', 确定度: 强度 })
                break
              case '质问':
                结果.set(命题, { 行为: '质问', 针对题元: '施事', 挑衅度: 强度 })
                break
              case '祈使':
                结果.set(命题, { 行为: '祈使', 强迫度: 强度 })
                break
              case '感叹':
                结果.set(命题, { 行为: '感叹', 情绪极性: '正面' })
                break
              case '反讽':
                结果.set(命题, { 行为: '反讽', 字面反转: true })
                break
            }
          }
          return 结果
        },
      },
      {
        节点id: '信息裁剪节点',
        读取槽位: ['言语行为'],
        写入槽位: '信息裁剪',
        执行: (): Map<原子命题, 信息裁剪注解> => {
          let 结果 = new Map<原子命题, 信息裁剪注解>()
          for (let 命题 of 语义核.命题列表) {
            let key = 命题反查key.get(命题) ?? ''
            let 项 = 决策按命题.get(key)
            结果.set(命题, {
              保留该命题: 项?.保留该命题 ?? true,
              省略题元列表: 项?.省略题元列表 ?? [],
              并入目标命题: null,
            })
          }
          return 结果
        },
      },
      {
        节点id: '词汇映射节点',
        读取槽位: ['信息裁剪'],
        写入槽位: '词汇映射',
        执行: (): Map<原子命题, 词汇映射注解> => {
          let 结果 = new Map<原子命题, 词汇映射注解>()
          for (let 命题 of 语义核.命题列表) {
            let key = 命题反查key.get(命题) ?? ''
            let 项 = 决策按命题.get(key)
            let 实体表 = new Map<话语实体, string>()
            for (let 实体 of Object.values(命题.论元表)) {
              let 命中 = 项?.实体词替换.find((r) => r.原概念 === 实体.概念原型)
              if (命中 !== undefined) 实体表.set(实体, 命中.目标词)
            }
            结果.set(命题, { 谓词目标词: 项?.谓词目标词 ?? null, 实体目标词表: 实体表 })
          }
          return 结果
        },
      },
      {
        节点id: '韵律封装节点',
        读取槽位: ['言语行为', '词汇映射'],
        写入槽位: '韵律封装',
        执行: (节点输入): Map<原子命题, 韵律封装注解> => {
          let 结果 = new Map<原子命题, 韵律封装注解>()
          语义核.命题列表.forEach((命题, 下标) => {
            let 言语行为 = 节点输入.已有注解.get(命题)?.言语行为
            结果.set(命题, {
              句首挂件: 选取情绪挂件(风格.句首挂件池, 言语行为, 下标, true),
              句尾助词: 选取情绪挂件(风格.句尾助词池, 言语行为, 下标, false),
              目标字数区间: 风格.典型句长区间,
              结尾标点: 风格.偏好结尾标点,
            })
          })
          return 结果
        },
      },
    ]

    let 已注解IR = await 执行注解流水线(初始IR, 节点列表)
    let 渲染清单 = 编译IR渲染清单(已注解IR)

    // Phase 3 & 4：受限表层渲染 + 语言形式透镜 Best-of-N 挑选
    let 候选数量 = Math.max(1, this.配置.候选数量 ?? 3)
    let 候选列表: string[] = []
    for (let 索引 = 0; 索引 < 候选数量; 索引++) {
      let 响应 = await 客户端.chat.completions.create({
        model: 模型配置.模型,
        temperature: 0.65,
        messages: [
          {
            role: 'system',
            content: [
              '你是受限表层语言渲染器。严格按照给定的命题、极性与修辞逻辑连接写出自然流畅的中文正文：',
              '1. 必须忠实保留每个命题的极性（特别是“否定”命题绝不能写成肯定）。',
              '2. 严格遵守韵律里的目标字数区间：单句尽量短促干脆，多用句号断句，不要用分号或长逗号把多个命题硬连成超长复句。',
              '3. 同一实体在相邻句子里不要反复重复全称，请自然使用代词（它、那里、对方）或承前省略。',
              '4. 严禁重复同一个命题来凑字数，严禁新增清单之外的鸡汤金句、空洞排比或结尾升华。只输出最终正文。',
            ].join('\n'),
          },
          {
            role: 'user',
            content: [渲染清单, '', `原始任务要求（注意满足篇幅与格式约束）：${输入.写作任务}`].join('\n'),
          },
        ],
      })
      let 文本 = 响应.choices[0]?.message.content?.trim() ?? ''
      if (文本 !== '') 候选列表.push(文本)
    }

    if (候选列表.length === 0) throw new Error('IR 流水线表层渲染未返回有效正文')

    let 最佳正文 = 候选列表[0] ?? ''
    let 最高契合度 = -Infinity
    let 候选评估列表: 流水线调试详情['候选评估列表'] = []
    for (let [下标, 候选] of 候选列表.entries()) {
      let 评估 = this.形式透镜.同步评估文本(候选, 语言形式目标)
      候选评估列表.push({ 序号: 下标 + 1, 正文: 候选, 总分: 评估.总分, 命中项: 评估.命中项, 偏离项: 评估.偏离项 })
      if (评估.总分 > 最高契合度) {
        最高契合度 = 评估.总分
        最佳正文 = 候选
      }
    }
    this.配置.调试回调?.({ 传输命题图, 语用决策, 渲染清单, 候选评估列表 })
    return 最佳正文
  }
}

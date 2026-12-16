import { 语言形式生成目标, 语言形式透镜, type 语言形式契合度结果 } from '@lsby/lens-box-language-form-lens'
import { jsonrepair } from 'jsonrepair'
import OpenAI from 'openai'
import type { z } from 'zod'
import { 生成实现, type 生成输入 } from '../../../base/generative.js'
import {
  批量语用决策Schema,
  脱敏流水线配置,
  默认模型配置,
  默认风格参数,
  type IR流水线模型配置,
  type IR流水线配置,
  type 候选评估详情,
  type 可序列化IR流水线配置,
  type 模型调用记录,
  type 流水线节点轨迹,
  type 流水线调试详情,
  type 风格参数配置,
} from './model/config.js'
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
} from './model/ir.js'
import { 序列化IR快照, 执行注解流水线, 编译IR渲染清单, type 通用注解节点 } from './model/pipeline.js'
import { 保存流水线中间记录 } from './model/recorder.js'

export type {
  IR流水线模型配置,
  IR流水线配置,
  候选评估详情,
  可序列化IR流水线配置,
  模型调用记录,
  流水线节点轨迹,
  流水线调试详情,
  风格参数配置,
}

function 提取并修复JSON(文本: string): unknown {
  let 清理 = 文本
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim()
  try {
    return JSON.parse(清理) as unknown
  } catch {
    let 匹配 = /\{[\s\S]*\}/.exec(清理)
    let 候选 = 匹配 !== null ? 匹配[0] : 清理
    return JSON.parse(jsonrepair(候选)) as unknown
  }
}

function 提取字数要求(写作任务: string): { 最小字数: number; 最大字数: number } | null {
  let 匹配 = /(\d+)\s*[～~\-－—至到]\s*(\d+)\s*字/.exec(写作任务)
  if (匹配 === null) return null
  let 最小字数 = Number(匹配[1])
  let 最大字数 = Number(匹配[2])
  if (Number.isFinite(最小字数) === false || Number.isFinite(最大字数) === false || 最小字数 <= 0) return null
  return { 最小字数, 最大字数: Math.max(最小字数, 最大字数) }
}

function 计算候选综合分(
  评估: 语言形式契合度结果,
  字数: number,
  字数要求: { 最小字数: number; 最大字数: number } | null,
  句长区间: [number, number],
): number {
  let 综合分 = 评估.总分
  if (字数要求 !== null) {
    let 中点 = (字数要求.最小字数 + 字数要求.最大字数) / 2
    if (字数 >= 字数要求.最小字数 && 字数 <= 字数要求.最大字数) {
      let 偏离比例 = Math.abs(字数 - 中点) / Math.max(1, 字数要求.最大字数 - 字数要求.最小字数)
      综合分 += 2 - 偏离比例 * 0.4
    } else if (字数 < 字数要求.最小字数) {
      综合分 -= (字数要求.最小字数 - 字数) / Math.max(1, 字数要求.最小字数)
    } else {
      综合分 -= (字数 - 字数要求.最大字数) / Math.max(1, 字数要求.最大字数)
    }
  }
  let 实测句长 = 评估.实测指标.平均句长
  if (实测句长 >= 句长区间[0] && 实测句长 <= 句长区间[1]) {
    综合分 += 0.5
  } else {
    let 越界距离 = 实测句长 < 句长区间[0] ? 句长区间[0] - 实测句长 : 实测句长 - 句长区间[1]
    综合分 -= Math.min(0.5, 越界距离 * 0.05)
  }
  return Number(综合分.toFixed(4))
}

export class IR流水线实现 extends 生成实现 {
  public readonly 名称 = 'ir-pipeline'
  public readonly 说明 =
    '无参考独立生成方案：将意图形式化为真值命题图，再经可插拔语用/风格注解流水线与形式透镜筛选生成正文。'
  public override readonly 配置: 可序列化IR流水线配置

  private readonly 完整配置: IR流水线配置
  private readonly 形式透镜 = new 语言形式透镜()

  public constructor(配置: IR流水线配置 = {}) {
    super()
    this.完整配置 = 配置
    this.配置 = 脱敏流水线配置(配置)
  }

  private async 调用JSON<T>(
    客户端: OpenAI,
    模型: string,
    阶段: string,
    调用记录: 模型调用记录[],
    系统提示: string,
    用户提示: string,
    schema: z.ZodType<T>,
  ): Promise<T> {
    let 消息列表: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: `${系统提示}\n请严格只输出合法 JSON，不要包含 Markdown 代码块或多余解释。` },
      { role: 'user', content: 用户提示 },
    ]
    let 最后错误: unknown = null
    let 支持温度 = this.完整配置.模型?.支持温度 ?? true
    let 支持JSON模式 = this.完整配置.模型?.支持JSON模式 ?? true
    for (let 尝试 = 0; 尝试 < 3; 尝试++) {
      let 输入快照 = 消息列表.map((m) => ({ ...m }))
      let 请求参数: Record<string, unknown> = {
        ...(支持温度 ? { temperature: 0.3 } : {}),
        ...(支持JSON模式 ? { response_format: { type: 'json_object' as const } } : {}),
      }
      let 开始毫秒 = Date.now()
      let 响应 = await 客户端.chat.completions.create({
        model: 模型,
        ...(支持温度 ? { temperature: 0.3 } : {}),
        ...(支持JSON模式 ? { response_format: { type: 'json_object' as const } } : {}),
        messages: 消息列表,
      })
      let 耗时毫秒 = Date.now() - 开始毫秒
      let 文本 = 响应.choices[0]?.message.content?.trim() ?? ''
      let 结束原因 = 响应.choices[0]?.finish_reason ?? null
      let 用量 = 响应.usage ?? null
      try {
        let 解析值 = schema.parse(提取并修复JSON(文本))
        调用记录.push({
          阶段,
          轮次: 尝试 + 1,
          模型,
          请求参数,
          输入消息: 输入快照,
          原始输出: 文本,
          耗时毫秒,
          结束原因,
          用量,
        })
        return 解析值
      } catch (错误) {
        let 错误信息 = 错误 instanceof Error ? 错误.message : String(错误)
        最后错误 = 错误
        调用记录.push({
          阶段,
          轮次: 尝试 + 1,
          模型,
          请求参数,
          输入消息: 输入快照,
          原始输出: 文本,
          耗时毫秒,
          结束原因,
          用量,
          解析错误: 错误信息,
        })
        消息列表.push({ role: 'assistant', content: 文本 })
        消息列表.push({ role: 'user', content: `JSON 校验失败，请严格按 schema 修复后重新输出纯 JSON：\n${错误信息}` })
      }
    }
    throw 最后错误 instanceof Error ? 最后错误 : new Error(String(最后错误))
  }

  public async 生成正文(输入: 生成输入): Promise<string> {
    let 开始时间戳 = Date.now()
    let 开始时间 = new Date(开始时间戳).toISOString()
    let 模型配置 = this.完整配置.模型 ?? 默认模型配置
    let 风格 = this.完整配置.风格参数 ?? 默认风格参数
    let 候选数量 = Math.max(1, this.完整配置.候选数量 ?? 3)
    let 字数要求 = 提取字数要求(输入.写作任务)
    let 客户端 = new OpenAI({ apiKey: 模型配置.密钥, baseURL: 模型配置.地址 })
    let 语言形式目标 = new 语言形式生成目标({
      句长倾向: 风格.句长倾向,
      停顿节奏倾向: 风格.停顿节奏倾向 ?? '短促句号利落',
      虚词密度倾向: 风格.虚词密度倾向 ?? '偏低',
    })

    let 模型调用列表: 模型调用记录[] = []
    let 节点轨迹列表: 流水线节点轨迹[] = []
    let 候选评估列表: 候选评估详情[] = []
    let 传输命题图: unknown = null
    let 水合语义快照: unknown = null
    let 语用决策: unknown = null
    let 最终注解快照: unknown = null
    let 渲染清单 = ''
    let 最佳候选序号: number | null = null
    let 最佳正文: string | null = null
    let 捕获错误: string | undefined = undefined

    try {
      let 目标中位字数 = 字数要求 === null ? 300 : Math.round((字数要求.最小字数 + 字数要求.最大字数) / 2)
      let 最小命题数 = 字数要求 === null ? 10 : Math.max(24, Math.round(目标中位字数 / 22))
      let 最大命题数 = 字数要求 === null ? 14 : Math.max(30, Math.round(目标中位字数 / 17))

      // Phase 1：先产出无文风、只管逻辑内容的真值命题图
      // 设计原则：只提供正向的形式语义与结构约束，严禁添加特化压制“AI 腔/翻译腔/特定病句”的负向黑名单。
      // 原因：黑名单属于打地鼠式过拟合，既破坏基准测试的公平性，也会掩盖命题图结构本身的缺陷。
      let 传输命题图结果 = await this.调用JSON(
        客户端,
        模型配置.模型,
        'Phase 1：真值命题图规划',
        模型调用列表,
        '你是一个形式语义规划器。只输出完成写作任务所需的客观命题图，不包含表层文风修辞。',
        [
          `写作任务：${输入.写作任务}`,
          `请提炼出干净简短的「核心话题」（如“站台上的等待”），并将完成该任务要表达的核心意思拆解为 ${String(最小命题数)}~${String(最大命题数)} 个具体、平铺直叙的原子命题。`,
          'JSON 结构：{"核心话题": string, "实体列表": [{"key": string, "概念原型": string, "实体类别": ...}], "命题列表": [{"key": string, "谓词": string, "论元": [{"角色": "施事", "实体key": "我"}], "算子": [...], "时体": ...}], "修辞边列表": [{"源key": string, "目标key": string, "关系": ..., "反事实"?: boolean}]}。',
          '重要要求：',
          '1. 论元数组中的每一项必须严格写成 {"角色": "...", "实体key": "..."} 对象。',
          '2. 围绕主题构思 5~6 个有时间推进和空间转换的具体生活场景（包含动作、器物与感官细节），避免反复围绕同一个抽象词打转。',
          '3. 算子与反事实边仅在语义确实需要否定、推测、必然或假设时使用，其余命题保持 []（直接肯定）自然推进。',
          '4. 枚举约束：实体类别仅限 人称|事物|抽象概念|事件；题元角色仅限 施事|受事|与事|工具|处所|原因|目标；算子为从外到内的有序数组，元素仅限 否定|可能|必然（空数组[]表示直接肯定）；时体仅限 已然|进行|未然|恒常|习惯重复；关系仅限 因果|条件|转折|让步|背景|并列|递进（反事实条件在条件边上设 反事实: true）。',
        ].join('\n'),
        命题图传输Schema,
      )
      传输命题图 = 传输命题图结果

      let { 语义核, 命题反查key } = 水合真值命题图(传输命题图结果)
      let 说话人: 话语实体 = { 概念原型: 风格.角色名称 ?? '说话人', 实体类别: '人称' }
      let 听话人: 话语实体 = { 概念原型: 风格.听话人称呼 ?? '读者', 实体类别: '人称' }

      let 初始IR: 形式化IR = {
        语境: {
          语场话题: 传输命题图结果.核心话题 ?? 输入.写作任务.slice(0, 40),
          语式媒介: 输入.写作任务.includes('对话') ? '即时对话' : '正式长文',
          说话人,
          听话人,
          权力差: 风格.权力差,
          社交距离: 风格.社交距离,
        },
        语义核,
        命题注解: new Map(),
      }
      水合语义快照 = 序列化IR快照(初始IR, 命题反查key)

      // Phase 2：通过结构化语用决策与独立护栏节点填充注解槽
      // 设计原则：只说明枚举与角色风格映射，不用负向示例限制词汇替换。
      let 命题摘要 = 语义核.命题列表
        .map(
          (命题) =>
            `${命题反查key.get(命题) ?? 'p'}: ${命题.谓词}(${Object.values(命题.论元表)
              .map((x) => x.概念原型)
              .join(',')})`,
        )
        .join('\n')

      let 语用决策结果 = await this.调用JSON(
        客户端,
        模型配置.模型,
        'Phase 2：语用决策',
        模型调用列表,
        '你是语用学与风格决策器。只输出各命题的结构化注解参数，不要输出正文句子。',
        [
          `目标角色心理与姿态：${风格.心理与姿态描述}`,
          `权力差=${风格.权力差}，社交距离=${风格.社交距离}，典型句长=${风格.典型句长区间[0]}~${风格.典型句长区间[1]} 字`,
          ...(风格.听话人称呼 !== undefined ? [`对听话人的称呼倾向：${风格.听话人称呼}`] : []),
          '待注解命题列表：',
          命题摘要,
          '严格字段与枚举要求（必须为下列枚举值之一，不可自创）：',
          '- 保留该命题: boolean（为保证文章篇幅与推进完整，默认设为 true，全篇最多仅将 1~2 条完全冗余的命题设为 false）',
          '- 省略题元列表: 数组，元素仅限 "施事"|"受事"|"与事"|"工具"|"处所"|"原因"|"目标"（连续相同施事可在后续命题省略 "施事"）',
          '- 面子威胁度: 仅限 "低"|"中"|"高"',
          '- 礼貌策略: 仅限 "直接无缓冲"|"正礼貌拉近"|"负礼貌退让"|"隐晦暗示"|"嘴硬缓冲"',
          '- 言语行为: 仅限 "断言"|"质问"|"祈使"|"感叹"|"反讽"（结合角色心理与姿态合理选用）',
          '- 情绪强度: 0~1 之间的小数',
          '- 谓词目标词: string | null；实体词替换: [{原概念, 目标词}]（按目标角色口吻做自然词汇映射，原词已自然时可留 null 或保持原词）',
          '请输出 JSON：{"命题决策": [{命题key, 保留该命题, 省略题元列表, 面子威胁度, 礼貌策略, 言语行为, 情绪强度, 谓词目标词, 实体词替换:[{原概念, 目标词}]}]}，确保覆盖全部命题 key。',
        ].join('\n'),
        批量语用决策Schema,
      )
      语用决策 = 语用决策结果

      let 决策按命题 = new Map<string, (typeof 语用决策结果.命题决策)[number]>()
      for (let 项 of 语用决策结果.命题决策) 决策按命题.set(项.命题key, 项)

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
            for (let 命题 of 语义核.命题列表) {
              let 言语行为 = 节点输入.已有注解.get(命题)?.言语行为
              结果.set(命题, {
                句首挂件: null,
                句尾助词: null,
                目标字数区间: 风格.典型句长区间,
                结尾标点: 言语行为?.行为 === '质问' ? '？' : 风格.偏好结尾标点,
              })
            }
            return 结果
          },
        },
      ]

      let 已注解IR = await 执行注解流水线(初始IR, 节点列表, {
        命题反查key,
        节点完成回调: (轨迹) => 节点轨迹列表.push(轨迹),
      })
      最终注解快照 = 序列化IR快照(已注解IR, 命题反查key)
      渲染清单 = 编译IR渲染清单(已注解IR)

      // Phase 3 & 4：并发受限表层渲染 + 综合形式透镜与篇幅约束的 Best-of-N 挑选
      // 设计原则：渲染提示词只正面描述角色口吻、句法节奏与语义忠实度，不加入打地鼠式的“禁止 AI 腔/禁止升华”黑名单。
      // 原因：生成侧只负责按正面结构与人设表达；模型无情节可写时的重复或套话应通过分幕叙事机制消解，表层偏离则交由 Phase 4 形式透镜与程序打分淘汰。
      let 渲染温度 = 模型配置.支持温度 !== false
      let 听话人说明 =
        风格.听话人称呼 !== undefined
          ? `叙述时请自然使用“${风格.听话人称呼}”与读者对话或吐槽，体现社交距离（${String(风格.社交距离)}）与权力差（${String(风格.权力差)}）。`
          : `叙述视角需符合社交距离（${String(风格.社交距离)}）与权力差（${String(风格.权力差)}）。`
      let 渲染任务们 = Array.from({ length: 候选数量 }, async (_, 索引) => {
        let 渲染消息: Array<{ role: 'system' | 'user'; content: string }> = [
          {
            role: 'system',
            content: [
              '你是受限表层语言渲染器。严格按照目标人设、命题算子与修辞逻辑连接写出自然流畅的中文正文：',
              `1. 角色人设与口吻：你是「${风格.角色名称 ?? '叙述者'}」，${风格.心理与姿态描述}。${听话人说明}`,
              `2. 句法与节奏：遵守「${风格.句长倾向}」（典型句长 ${String(风格.典型句长区间[0])}~${String(风格.典型句长区间[1])} 字）与停顿节奏「${风格.停顿节奏倾向 ?? '短促句号利落'}」，并按清单中的言语行为（质问/反讽/感叹/断言）体现语气变化。`,
              '3. 忠实算子辖域与修辞连接：保留否定、可能、必然辖域及反事实条件关系；同一实体在相邻句子里自然使用代词或承前省略。',
              '4. 围绕清单中的命题展开具体细节与场景过渡，依次完整渲染各命题，确保全文字数落在题目要求区间内，只输出最终正文。',
            ].join('\n'),
          },
          {
            role: 'user',
            content: [渲染清单, '', `原始任务要求（务必满足篇幅与格式约束）：${输入.写作任务}`].join('\n'),
          },
        ]
        let 请求参数: Record<string, unknown> = 渲染温度 ? { temperature: 0.65 } : {}
        let 调用开始 = Date.now()
        let 响应 = await 客户端.chat.completions.create({
          model: 模型配置.模型,
          ...(渲染温度 ? { temperature: 0.65 } : {}),
          messages: 渲染消息,
        })
        let 耗时毫秒 = Date.now() - 调用开始
        let 文本 = 响应.choices[0]?.message.content?.trim() ?? ''
        let 记录: 模型调用记录 = {
          阶段: `Phase 3：表层渲染 候选 ${索引 + 1}`,
          轮次: 1,
          模型: 模型配置.模型,
          请求参数,
          输入消息: 渲染消息,
          原始输出: 文本,
          耗时毫秒,
          结束原因: 响应.choices[0]?.finish_reason ?? null,
          用量: 响应.usage ?? null,
        }
        return { 文本, 记录 }
      })
      let 渲染结果们 = await Promise.all(渲染任务们)
      let 候选列表: string[] = []
      for (let 项 of 渲染结果们) {
        模型调用列表.push(项.记录)
        if (项.文本 !== '') 候选列表.push(项.文本)
      }

      if (候选列表.length === 0) throw new Error('IR 流水线表层渲染未返回有效正文')

      let 最高综合分 = -Infinity
      for (let [下标, 候选] of 候选列表.entries()) {
        let 评估 = this.形式透镜.同步评估文本(候选, 语言形式目标)
        let 序号 = 下标 + 1
        let 字数 = [...候选].length
        let 综合分 = 计算候选综合分(评估, 字数, 字数要求, 风格.典型句长区间)
        候选评估列表.push({
          序号,
          正文: 候选,
          字数,
          总分: 评估.总分,
          综合分,
          命中项: 评估.命中项,
          偏离项: 评估.偏离项,
          实测指标: 评估.实测指标,
        })
        if (综合分 > 最高综合分) {
          最高综合分 = 综合分
          最佳正文 = 候选
          最佳候选序号 = 序号
        }
      }

      return 最佳正文 ?? ''
    } catch (错误) {
      捕获错误 = 错误 instanceof Error ? 错误.message : String(错误)
      throw 错误
    } finally {
      let 结束时间戳 = Date.now()
      let 详情: 流水线调试详情 = {
        状态: 捕获错误 === undefined ? 'completed' : 'failed',
        开始时间,
        结束时间: new Date(结束时间戳).toISOString(),
        总耗时毫秒: 结束时间戳 - 开始时间戳,
        写作任务: 输入.写作任务,
        运行参数: {
          模型: {
            地址: 模型配置.地址,
            模型: 模型配置.模型,
            密钥已配置: 模型配置.密钥 !== '',
            ...(模型配置.是否支持函数调用 !== undefined ? { 是否支持函数调用: 模型配置.是否支持函数调用 } : {}),
            ...(模型配置.支持温度 !== undefined ? { 支持温度: 模型配置.支持温度 } : {}),
            ...(模型配置.支持JSON模式 !== undefined ? { 支持JSON模式: 模型配置.支持JSON模式 } : {}),
          },
          候选数量,
          风格参数: 风格,
          形式生成目标: 语言形式目标.导出快照(),
        },
        传输命题图,
        水合语义快照,
        语用决策,
        节点轨迹列表,
        最终注解快照,
        渲染清单,
        候选评估列表,
        最佳候选序号,
        最终正文: 最佳正文,
        模型调用列表,
        ...(捕获错误 !== undefined ? { 错误: 捕获错误 } : {}),
      }
      this.完整配置.调试回调?.(详情)
      if (输入.记录目录 !== undefined) {
        await 保存流水线中间记录(输入.记录目录, 详情)
      }
    }
  }
}

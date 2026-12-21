import { z } from 'zod'
import { 正文候选, 正文结构Schema } from '../ir/body-candidate.js'
import { 规划错误 } from '../ir/plan-errors.js'
import type { 成文排版参数配置 } from '../runtime/config.js'
import type { 韵律封装理论参数 } from '../theories/prosody-theory.js'
import type { 模型调用器 } from '../theories/type/theory-types.js'

export type 句长区间 = readonly [number, number]

function 统计字数(文本: string): number {
  return [...文本.replace(/[^\p{L}\p{N}]/gu, '')].length
}

/** 逐句统计字数，标点与空白不计。 */
export function 统计句长(正文: string): number[] {
  return 正文
    .split(/(?<=[。？！?!…])|\n/u)
    .map(统计字数)
    .filter((字数) => 字数 > 0)
}

function 平均值(列表: readonly number[]): number {
  return 列表.reduce((累计, 当前) => 累计 + 当前, 0) / 列表.length
}

/** 从参考例句统计句长参数，区间取中间多数句子的范围；句子太少时无法判断，返回 null。 */
export function 统计例句句长参数(
  例句列表: readonly string[],
): Pick<韵律封装理论参数, '句长倾向' | '典型句长区间'> | null {
  let 句长 = 例句列表.flatMap(统计句长).sort((甲, 乙) => 甲 - 乙)
  if (句长.length < 3) return null
  let 取分位 = (比例: number): number => 句长[Math.round((句长.length - 1) * 比例)] ?? 0
  let 平均 = 平均值(句长)
  let 最小 = Math.max(1, Math.min(取分位(0.2), Math.floor(平均 * 0.8)))
  let 最大 = Math.max(取分位(0.8), Math.ceil(平均 * 1.2))
  return {
    句长倾向: 平均 <= 10 ? '极短碎句' : 平均 <= 16 ? '短句为主' : 平均 <= 32 ? '长短交错' : '绵密长句',
    典型句长区间: [最小, 最大],
  }
}

/** 判断整篇平均句长偏离目标的方向；句子太少而无法继续合并时视为符合。 */
export function 判断句长偏差(正文: string, [最小, 最大]: 句长区间): '过短' | '过长' | '符合' {
  let 句长 = 统计句长(正文)
  if (句长.length === 0) return '符合'
  let 平均 = 平均值(句长)
  if (平均 > 最大) return '过长'
  if (平均 < 最小 && 句长.length > 1) return '过短'
  return '符合'
}

export function 构造句长要求([最小, 最大]: 句长区间): string {
  return `整篇句长：从一个句末标点到下一个句末标点算一句，多数句子应在 ${String(最小)}～${String(最大)} 字之间，长短自然变化。这一条优先于清单里的单句参考字数，需要时可把几条提及并进一句，或把一条提及拆成几句。`
}

/** 成文句长偏离目标时只重排断句，正文增删过多则退回重做。 */
export async function 调整断句(输入: {
  模型: 模型调用器
  候选: 正文候选
  区间: 句长区间
  偏差: '过短' | '过长'
  成文排版: 成文排版参数配置
}): Promise<正文候选> {
  let 结构 = 输入.候选.获得结构()
  let 原字数 = 统计字数(结构.片段列表.map((片段) => 片段.正文).join(''))
  let 当前平均 = Math.round(平均值(统计句长(输入.候选.获得正文())))
  return 输入.模型.调用JSON(
    '断句调整',
    '你只调整断句，不改意思，不增删内容，不改变片段划分。',
    [
      `当前平均每句 ${String(当前平均)} 字，需要调整到多数句子在 ${String(输入.区间[0])}～${String(输入.区间[1])} 字之间。`,
      输入.偏差 === '过短'
        ? '把意思相连的相邻句子用逗号和必要的连接词并成一句。'
        : '在意思完整的地方把长句拆成几句，必要时补上主语。',
      '其余字词尽量不动，标题保持原样，句子之间仍要有长有短。',
      `待调整正文：${JSON.stringify(结构)}`,
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(正文结构Schema))}`,
    ].join('\n'),
    正文结构Schema.transform((新结构) => {
      let 新字数 = 统计字数(新结构.片段列表.map((片段) => 片段.正文).join(''))
      if (Math.abs(新字数 - 原字数) > 原字数 * 0.15) {
        throw new 规划错误([
          { 位置: '片段列表', 原因: `只允许调整断句，但字数从 ${String(原字数)} 变成了 ${String(新字数)}` },
        ])
      }
      return new 正文候选({ 结构: 新结构, 话语: 输入.候选.获得话语(), ...输入.成文排版 })
    }),
  )
}

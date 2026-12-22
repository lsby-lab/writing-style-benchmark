import { z } from 'zod'
import { 提及标注槽位, type 写作IR槽位 } from '../ir/ir.js'
import { 编译渲染清单, type 可渲染IR } from '../render/render-manifest.js'
import type { 模型调用器 } from '../theories/type/theory-types.js'
import { 修复节点Schema, 流水线图, 边Schema, type 节点传输数据, type 边传输数据 } from './pipeline-graph.js'
import { 构造固定说明, 规划系统提示 } from './pipeline-planner.js'
import { 全部理论定义 } from './theory-registry.js'

export let 修复规划Schema = z
  .object({
    思路: z
      .string()
      .trim()
      .min(1)
      .describe('先想清楚再填其余字段：问题出在哪里、哪些标注需要改、用哪些理论按什么顺序改、为什么'),
    节点列表: z.array(修复节点Schema).min(1),
    边列表: z.array(边Schema),
  })
  .strict()

export type 修复计划 = Readonly<{ 思路: string; 图: 流水线图 }>

function 列出已有槽位(ir: 可渲染IR): Set<写作IR槽位> {
  let 槽位们 = new Set<写作IR槽位>()
  for (let [槽位, 值] of Object.entries(ir)) {
    if (槽位 === '任务摘要' || 槽位 === '发声者' || 值 === undefined) continue
    槽位们.add(槽位 as 写作IR槽位)
  }
  return 槽位们
}

/**
 * 渲染前发现问题时，让模型从当前中间表示出发规划一条只解决这些问题的修复流水线。
 * 修复流水线只能使用表达层理论，节点产物替换中间表示中同一位置的标注。
 */
export async function 规划修复流水线(输入: {
  模型: 模型调用器
  任务: string
  ir: 可渲染IR
  原流水线: Readonly<{ 节点列表: readonly 节点传输数据[]; 边列表: readonly 边传输数据[] }>
  问题列表: readonly string[]
  温度: number
}): Promise<修复计划> {
  let 修复上下文 = { 讲述: 输入.ir.讲述, 已有槽位: 列出已有槽位(输入.ir) }
  let 表达层理论 = 全部理论定义.filter((定义) => 定义.说明书.写入 !== '内容' && 定义.说明书.写入 !== '讲述')
  let 可限定理论 = 表达层理论.filter((定义) => 提及标注槽位.has(定义.说明书.写入))
  return 输入.模型.调用JSON(
    '修复规划',
    规划系统提示,
    [
      构造固定说明(输入.任务),
      '',
      '## 修复阶段',
      '流水线已经执行完毕，还没有成文。程序在成文前检查中间表示时发现了问题，需要你规划一条修复流水线，只解决这些问题。',
      '- 修复流水线从当前的中间表示出发，不重新执行原流水线。世界层与讲述层保持不变，只能使用表达层理论：' +
        表达层理论.map((定义) => 定义.说明书.标识).join('、') +
        '。',
      '- 修复节点写下的标注替换当前中间表示中同一位置的标注，没有写到的位置保持原样。节点读到的是当前中间表示，再加上它上游修复节点的产物。',
      `- 标注挂在命题提及上的理论（${可限定理论.map((定义) => 定义.说明书.标识).join('、')}）可以用「限定节拍key列表」只处理部分节拍；其余理论填 null。`,
      '- 硬依赖已经由当前中间表示满足；软依赖的先后仍会影响结果。边的含义与原流水线相同。修复完成后程序会自动成文，不需要渲染节点。',
      '- 参数按需要重新填写，可以与原流水线不同。',
      '',
      '## 原流水线',
      JSON.stringify(输入.原流水线),
      '',
      '## 当前中间表示（渲染清单）',
      编译渲染清单(输入.ir),
      '',
      '## 发现的问题',
      ...输入.问题列表,
      '',
      `严格 JSON 协议：${JSON.stringify(z.toJSONSchema(修复规划Schema))}`,
    ].join('\n'),
    修复规划Schema.transform((数据) => {
      let 图 = new 流水线图(输入.ir.发声者, 数据.节点列表, 数据.边列表, 修复上下文)
      图.校验修复完整()
      return { 思路: 数据.思路, 图 }
    }),
    { 温度: 输入.温度 },
  )
}

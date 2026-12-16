import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { 流水线调试详情 } from './debug-types.js'

async function 写入JSON文件(目标路径: string, 内容: unknown): Promise<void> {
  await writeFile(目标路径, JSON.stringify(内容, null, 2) + '\n', 'utf8')
}

function 汇总模型用量(详情: 流水线调试详情): {
  调用次数: number
  模型总耗时毫秒: number
  按阶段统计: Array<{ 阶段: string; 轮次: number; 耗时毫秒: number; 结束原因: string | null; 是否有错: boolean }>
} {
  let 模型总耗时毫秒 = 0
  let 按阶段统计 = 详情.模型调用列表.map((项) => {
    模型总耗时毫秒 += 项.耗时毫秒
    return {
      阶段: 项.阶段,
      轮次: 项.轮次,
      耗时毫秒: 项.耗时毫秒,
      结束原因: 项.结束原因,
      是否有错: 项.解析错误 !== undefined,
    }
  })
  return { 调用次数: 详情.模型调用列表.length, 模型总耗时毫秒, 按阶段统计 }
}

/** 将 IR 流水线的运行参数、中间产物、节点轨迹、候选评估与完整模型调用写入基线目录。 */
export async function 保存流水线中间记录(基线目录: string, 详情: 流水线调试详情): Promise<void> {
  let 输出目录 = path.join(基线目录, 'ir-pipeline')
  await mkdir(输出目录, { recursive: true })

  let 最佳候选 =
    详情.最佳候选序号 === null ? null : (详情.候选评估列表.find((项) => 项.序号 === 详情.最佳候选序号) ?? null)

  await Promise.all([
    写入JSON文件(path.join(输出目录, 'run-summary.json'), {
      模型版本: 3,
      状态: 详情.状态,
      开始时间: 详情.开始时间,
      结束时间: 详情.结束时间,
      总耗时毫秒: 详情.总耗时毫秒,
      写作任务: 详情.写作任务,
      运行参数: 详情.运行参数,
      模型统计: 汇总模型用量(详情),
      最佳候选序号: 详情.最佳候选序号,
      最佳候选得分: 最佳候选?.总分 ?? null,
      最佳候选综合分: 最佳候选?.综合分 ?? null,
      最佳候选字数: 最佳候选?.字数 ?? null,
      错误: 详情.错误 ?? null,
    }),
    写入JSON文件(path.join(输出目录, 'phase1-content-model.json'), {
      模型版本: 3,
      内容: 详情.内容记录,
      初始IR记录: 详情.初始IR记录,
    }),
    写入JSON文件(path.join(输出目录, 'phase1b-discourse-plan.json'), 详情.话语计划),
    写入JSON文件(path.join(输出目录, 'phase2-pragmatic-decisions.json'), {
      语用决策: 详情.语用决策,
      节点轨迹列表: 详情.节点轨迹列表,
      最终注解快照: 详情.最终注解快照,
    }),
    writeFile(path.join(输出目录, 'phase2-render-manifest.txt'), 详情.渲染清单, 'utf8'),
    写入JSON文件(path.join(输出目录, 'phase3-4-candidates.json'), {
      形式生成目标: 详情.运行参数.形式生成目标,
      最佳候选序号: 详情.最佳候选序号,
      候选评估列表: 详情.候选评估列表,
      候选生成错误: 详情.候选生成错误,
    }),
    写入JSON文件(path.join(输出目录, 'llm-calls.json'), 详情.模型调用列表),
  ])
}

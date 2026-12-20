import { z } from 'zod'
import { 内容模型 } from '../ir/content-model.js'
import { 内容传输Schema } from '../ir/content-schema.js'
import { 话语计划, type 命题提及 } from '../ir/discourse-plan.js'
import { 话语计划传输Schema } from '../ir/discourse-schema.js'
import type {
  信息结构注解,
  信息裁剪注解,
  修辞扩展注解,
  基础IR,
  礼貌策略注解,
  言语行为注解,
  评价策略注解,
  词汇映射注解,
  语域注解,
  韵律封装注解,
} from '../ir/ir.js'
import type { 人设参数配置, 成文排版参数配置, 理论参数集配置, 风格参数配置 } from '../runtime/config.js'
import { 评价与级差理论, 评价决策Schema } from '../theories/appraisal-theory.js'
import { 构造话语预计算约束 } from '../theories/discourse-theory.js'
import { 信息结构决策Schema, 信息结构理论 } from '../theories/information-structure-theory.js'
import { 信息裁剪决策Schema, 信息裁剪理论 } from '../theories/information-trimming-theory.js'
import { 词汇映射决策Schema, 词汇映射理论 } from '../theories/lexical-mapping-theory.js'
import { 礼貌决策Schema, 礼貌策略理论 } from '../theories/politeness-theory.js'
import { 韵律决策Schema, 韵律封装理论, type 韵律封装理论参数 } from '../theories/prosody-theory.js'
import { 语域理论 } from '../theories/register-theory.js'
import { 修辞扩展卫星类型Schema, 修辞扩展理论 } from '../theories/rhetorical-expansion-theory.js'
import { 言语行为决策Schema, 言语行为理论 } from '../theories/speech-act-theory.js'

export let 自主修辞扩展决策Schema = z
  .object({
    提及决策: z
      .array(
        z
          .object({
            提及key: z.string().trim().min(1),
            核心性: z.enum(['主干核心', '辅助支撑']),
            卫星列表: z
              .array(z.object({ 扩展类型: 修辞扩展卫星类型Schema, 扩展方向: z.string().trim().min(1) }).strict())
              .max(5),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()

export type 部分写作IR = 基础IR & {
  内容?: 内容模型
  语域?: 语域注解
  话语?: 话语计划
  礼貌策略?: ReadonlyMap<命题提及, 礼貌策略注解>
  言语行为?: ReadonlyMap<命题提及, 言语行为注解>
  评价策略?: ReadonlyMap<命题提及, 评价策略注解>
  信息裁剪?: ReadonlyMap<命题提及, 信息裁剪注解>
  修辞扩展?: ReadonlyMap<命题提及, 修辞扩展注解>
  信息结构?: ReadonlyMap<命题提及, 信息结构注解>
  词汇映射?: ReadonlyMap<命题提及, 词汇映射注解>
  韵律封装?: ReadonlyMap<命题提及, 韵律封装注解>
}

export let 确定性理论标识Schema = z.enum(['语域'])
export let 推理理论标识Schema = z.enum(['内容', '话语', '礼貌', '行为', '评价', '裁剪', '扩展', '结构', '词汇', '韵律'])
export let 可查看IR字段Schema = z.enum([
  '内容',
  '语域',
  '话语',
  '礼貌策略',
  '言语行为',
  '评价策略',
  '信息裁剪',
  '修辞扩展',
  '信息结构',
  '词汇映射',
  '韵律封装',
])

let 默认自主韵律参数: 韵律封装理论参数 = {
  句长倾向: '长短交错',
  停顿节奏倾向: '短促句号利落',
  音步偏好: '随语域自动',
  典型句长区间: [8, 22],
  语气助词补偿: '按需偶用',
}

function 断言已就绪<T>(值: T | undefined, 名称: string): T {
  if (值 === undefined) {
    throw new Error(`缺少前置 IR 字段: ${名称}。请先完成对应的前置理论。`)
  }
  return 值
}

/** 构造自主工作台使用的风格参数配置。 */
export function 构造工作台风格(
  人设: 人设参数配置,
  成文排版: 成文排版参数配置,
  理论: 理论参数集配置,
  语域?: 语域注解,
): 风格参数配置 {
  return {
    人设,
    理论: {
      ...理论,
      语域: 语域 !== undefined ? { 权力差: 语域.权力差, 社交距离: 语域.社交距离, 语式媒介: 语域.语式媒介 } : 理论.语域,
    },
    成文排版,
  }
}

function 序列化提及映射<T>(映射: ReadonlyMap<命题提及, T> | undefined): Array<{ 提及key: string; 值: T }> | null {
  if (映射 === undefined) return null
  let 结果: Array<{ 提及key: string; 值: T }> = []
  for (let [提及, 值] of 映射.entries()) {
    结果.push({ 提及key: 提及.key, 值 })
  }
  return 结果
}

function 序列化词汇映射(映射: ReadonlyMap<命题提及, 词汇映射注解> | undefined): unknown {
  if (映射 === undefined) return null
  let 结果: Array<{ 提及key: string; 谓词目标词: string | null; 实体目标词表: Record<string, string> }> = []
  for (let [提及, 注解] of 映射.entries()) {
    let 实体词表: Record<string, string> = {}
    for (let [实体, 目标词] of 注解.实体目标词表.entries()) {
      实体词表[实体.概念原型] = 目标词
    }
    结果.push({ 提及key: 提及.key, 谓词目标词: 注解.谓词目标词, 实体目标词表: 实体词表 })
  }
  return 结果
}

/** 按字段名读取可序列化的 IR 切片内容。 */
export function 读取序列化IR切片(ir: 部分写作IR, 字段: z.infer<typeof 可查看IR字段Schema>): unknown {
  switch (字段) {
    case '内容':
      return ir.内容?.导出快照() ?? null
    case '语域':
      return ir.语域 ?? null
    case '话语':
      return ir.话语?.导出快照() ?? null
    case '礼貌策略':
      return 序列化提及映射(ir.礼貌策略)
    case '言语行为':
      return 序列化提及映射(ir.言语行为)
    case '评价策略':
      return 序列化提及映射(ir.评价策略)
    case '信息裁剪':
      return 序列化提及映射(ir.信息裁剪)
    case '修辞扩展':
      return 序列化提及映射(ir.修辞扩展)
    case '信息结构':
      return 序列化提及映射(ir.信息结构)
    case '词汇映射':
      return 序列化词汇映射(ir.词汇映射)
    case '韵律封装':
      return 序列化提及映射(ir.韵律封装)
  }
}

function 清空提及级注解(ir: 部分写作IR): void {
  delete ir.礼貌策略
  delete ir.言语行为
  delete ir.评价策略
  delete ir.信息裁剪
  delete ir.修辞扩展
  delete ir.信息结构
  delete ir.词汇映射
  delete ir.韵律封装
}

/** 执行纯确定性理论并写入工作台 IR。 */
export function 应用确定性理论到IR(
  ir: 部分写作IR,
  _标识: z.infer<typeof 确定性理论标识Schema>,
  原始参数: unknown,
  获得状态: () => Record<string, boolean>,
): unknown {
  let 内容 = 断言已就绪(ir.内容, '内容')
  let 参数 = 语域理论.参数Schema.parse(原始参数)
  let 增量 = new 语域理论({ 参数 }).applySync({ 内容 })
  ir.语域 = 增量.语域
  return { 已更新: '语域', 语域: 增量.语域, 当前IR状态: 获得状态() }
}

/** 校验并提交推理型理论的 IR 切片，同时处理上游变更时的下游失效清理。 */
export function 提交推理切片到IR(
  ir: 部分写作IR,
  标识: z.infer<typeof 推理理论标识Schema>,
  原始载荷: unknown,
  获得状态: () => Record<string, boolean>,
): unknown {
  switch (标识) {
    case '内容': {
      let 数据 = 内容传输Schema.parse(原始载荷)
      let 内容 = new 内容模型(数据)
      let 曾有下游 = ir.语域 !== undefined || ir.话语 !== undefined
      ir.内容 = 内容
      delete ir.语域
      delete ir.话语
      清空提及级注解(ir)
      return {
        已更新: '内容',
        核心话题: 内容.获得核心话题(),
        事件数: 内容.获得事件列表().length,
        命题数: 内容.获得命题列表().length,
        话语预计算约束: 构造话语预计算约束(内容),
        ...(曾有下游 ? { 提示: '内容模型已更新，下游语域、话语及提及级切片已清空。' } : {}),
        当前IR状态: 获得状态(),
      }
    }
    case '话语': {
      let 内容 = 断言已就绪(ir.内容, '内容')
      let 数据 = 话语计划传输Schema.parse(原始载荷)
      let 话语 = new 话语计划(内容, 数据)
      let 曾有提及注解 = ir.礼貌策略 !== undefined || ir.言语行为 !== undefined
      ir.话语 = 话语
      清空提及级注解(ir)
      return {
        已更新: '话语',
        片段数: 话语.获得片段列表().length,
        提及数: 话语.获得提及列表().length,
        提及key列表: 话语.获得提及列表().map((提及) => 提及.key),
        ...(曾有提及注解 ? { 提示: '话语计划已更新，下游所有提及级切片已清空。' } : {}),
        当前IR状态: 获得状态(),
      }
    }
    case '礼貌': {
      let 话语 = 断言已就绪(ir.话语, '话语')
      let 数据 = 礼貌决策Schema.parse(原始载荷)
      ir.礼貌策略 = 礼貌策略理论.从决策构造表(
        话语,
        数据.提及决策.map((项) => ({ 提及: 话语.获得提及(项.提及key), 面子威胁度: 项.面子威胁度, 策略: 项.礼貌策略 })),
      )
      return { 已更新: '礼貌策略', 覆盖提及数: ir.礼貌策略.size, 当前IR状态: 获得状态() }
    }
    case '行为': {
      let 话语 = 断言已就绪(ir.话语, '话语')
      let 数据 = 言语行为决策Schema.parse(原始载荷)
      ir.言语行为 = 言语行为理论.从决策构造表(
        话语,
        数据.提及决策.map((项) => ({
          提及: 话语.获得提及(项.提及key),
          言语行为: 项.言语行为,
          情绪强度: 项.情绪强度,
          针对题元: 项.针对题元,
          情绪极性: 项.情绪极性,
        })),
      )
      if (ir.韵律封装 !== undefined) {
        delete ir.韵律封装
      }
      return { 已更新: '言语行为', 覆盖提及数: ir.言语行为.size, 当前IR状态: 获得状态() }
    }
    case '评价': {
      let 话语 = 断言已就绪(ir.话语, '话语')
      let 数据 = 评价决策Schema.parse(原始载荷)
      ir.评价策略 = 评价与级差理论.从决策构造表(
        话语,
        数据.提及决策.map((项) => ({
          提及: 话语.获得提及(项.提及key),
          态度类型: 项.态度类型,
          介入方式: 项.介入方式,
          级差力度: 项.级差力度,
          修饰方式: 项.修饰方式,
          目标修饰词: 项.目标修饰词,
        })),
      )
      if (ir.韵律封装 !== undefined) {
        delete ir.韵律封装
      }
      return { 已更新: '评价策略', 覆盖提及数: ir.评价策略.size, 当前IR状态: 获得状态() }
    }
    case '裁剪': {
      let 内容 = 断言已就绪(ir.内容, '内容')
      let 话语 = 断言已就绪(ir.话语, '话语')
      let 数据 = 信息裁剪决策Schema.parse(原始载荷)
      ir.信息裁剪 = 信息裁剪理论.从决策构造表(
        内容,
        话语,
        数据.提及决策.map((项) => ({
          提及: 话语.获得提及(项.提及key),
          保留该提及: 项.保留该提及,
          省略题元列表: 项.省略题元列表,
          并入目标提及key: 项.并入目标提及key,
        })),
      )
      if (ir.修辞扩展 !== undefined) {
        delete ir.修辞扩展
      }
      return { 已更新: '信息裁剪', 覆盖提及数: ir.信息裁剪.size, 当前IR状态: 获得状态() }
    }
    case '扩展': {
      let 话语 = 断言已就绪(ir.话语, '话语')
      let 信息裁剪 =
        ir.信息裁剪 ??
        new Map(
          话语
            .获得提及列表()
            .map((提及) => [提及, { 保留该提及: true, 省略题元列表: [], 并入目标提及: null } satisfies 信息裁剪注解]),
        )
      let 数据 = 自主修辞扩展决策Schema.parse(原始载荷)
      ir.修辞扩展 = 修辞扩展理论.从决策构造表(
        话语,
        信息裁剪,
        数据.提及决策.map((项) => ({ 提及: 话语.获得提及(项.提及key), 核心性: 项.核心性, 卫星列表: 项.卫星列表 })),
      )
      return { 已更新: '修辞扩展', 覆盖提及数: ir.修辞扩展.size, 当前IR状态: 获得状态() }
    }
    case '结构': {
      let 话语 = 断言已就绪(ir.话语, '话语')
      let 数据 = 信息结构决策Schema.parse(原始载荷)
      ir.信息结构 = 信息结构理论.从决策构造表(
        话语,
        数据.提及决策.map((项) => ({
          提及: 话语.获得提及(项.提及key),
          焦点类型: 项.焦点类型,
          预设依据: 项.预设依据,
          信息包装: 项.信息包装,
        })),
      )
      return { 已更新: '信息结构', 覆盖提及数: ir.信息结构.size, 当前IR状态: 获得状态() }
    }
    case '词汇': {
      let 内容 = 断言已就绪(ir.内容, '内容')
      let 话语 = 断言已就绪(ir.话语, '话语')
      let 数据 = 词汇映射决策Schema.parse(原始载荷)
      ir.词汇映射 = 词汇映射理论.从决策构造表(
        内容,
        话语,
        数据.提及决策.map((项) => ({
          提及: 话语.获得提及(项.提及key),
          谓词目标词: 项.谓词目标词,
          实体词替换: 项.实体词替换,
        })),
      )
      return { 已更新: '词汇映射', 覆盖提及数: ir.词汇映射.size, 当前IR状态: 获得状态() }
    }
    case '韵律': {
      let 话语 = 断言已就绪(ir.话语, '话语')
      let 言语行为 =
        ir.言语行为 ??
        new Map(话语.获得提及列表().map((提及) => [提及, { 行为: '断言', 确定度: 0.5 } satisfies 言语行为注解]))
      let 评价策略 =
        ir.评价策略 ??
        new Map(
          话语
            .获得提及列表()
            .map((提及) => [
              提及,
              {
                态度类型: '无显性评价',
                介入方式: '独白断言',
                级差力度: '低',
                修饰方式: '零修饰白描',
                目标修饰词: null,
              } satisfies 评价策略注解,
            ]),
        )
      let 数据 = 韵律决策Schema.parse(原始载荷)
      ir.韵律封装 = 韵律封装理论.从决策构造表(
        话语,
        言语行为,
        评价策略,
        默认自主韵律参数,
        数据.提及决策.map((项) => ({
          提及: 话语.获得提及(项.提及key),
          语调单位数: 项.语调单位数,
          边界调型: 项.边界调型,
          音步策略: 项.音步策略,
          句尾助词: 项.句尾助词,
          目标字数区间: 项.目标字数区间,
          结尾标点: 项.结尾标点,
        })),
      )
      return { 已更新: '韵律封装', 覆盖提及数: ir.韵律封装.size, 当前IR状态: 获得状态() }
    }
  }
}

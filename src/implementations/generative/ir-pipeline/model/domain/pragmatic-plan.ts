import type { z } from 'zod'
import { 批量语用决策Schema } from '../planning/pragmatic-schema.js'
import type { 风格参数配置 } from '../runtime/config.js'
import type { 命题提及 } from './discourse-plan.js'
import { 形式化IR, type 标准注解映射, type 题元角色 } from './ir.js'
import type { 通用注解节点 } from './pipeline.js'

type 语用决策数据 = z.infer<typeof 批量语用决策Schema>

/**
 * 语用方案规定一份话语计划中每次提及的表达选择。
 * 它维护决策覆盖、实体替换与裁剪约束，并将这些选择提供给五个表达注解节点。
 */
export class 语用方案 {
  private readonly ir: 形式化IR
  private readonly 数据: 语用决策数据
  private readonly 风格: 风格参数配置
  private readonly 决策表 = new Map<命题提及, 语用决策数据['提及决策'][number]>()

  public constructor(ir: 形式化IR, 输入: 语用决策数据, 风格: 风格参数配置) {
    this.ir = ir
    this.数据 = 批量语用决策Schema.parse(输入)
    this.风格 = structuredClone(风格)
    let 数据 = this.数据
    for (let 项 of 数据.提及决策) {
      let 提及 = ir.获得话语().获得提及(项.提及key)
      if (this.决策表.has(提及)) throw new Error(`重复的语用决策：${项.提及key}`)
      let 实体名称 = new Set(Object.values(ir.获得内容().获得命题语义(提及.命题).论元表).map((实体) => 实体.概念原型))
      let 替换名称 = new Set<string>()
      for (let 替换 of 项.实体词替换) {
        if (实体名称.has(替换.原概念) === false || 替换名称.has(替换.原概念))
          throw new Error(`提及 ${提及.key} 有无效或重复的实体词替换`)
        替换名称.add(替换.原概念)
      }
      let 已省略 = new Set<题元角色>()
      for (let 角色 of 项.省略题元列表) {
        if (ir.获得内容().获得命题语义(提及.命题).论元表[角色] === undefined || 已省略.has(角色))
          throw new Error(`提及 ${提及.key} 有无效或重复的省略题元`)
        已省略.add(角色)
      }
      if (项.并入目标提及key !== null) ir.获得话语().获得提及(项.并入目标提及key)
      this.决策表.set(提及, 项)
    }
    let 提及列表 = ir.获得话语().获得提及列表()
    for (let 提及 of 提及列表) {
      if (this.决策表.has(提及) === false) throw new Error(`缺少提及 ${提及.key} 的语用决策`)
    }

    let 裁剪注解 = this.生成槽位<'信息裁剪'>((提及) => this.构造裁剪(提及))
    new 形式化IR({
      语境: ir.获得语境(),
      内容: ir.获得内容(),
      话语: ir.获得话语(),
      提及注解: new Map([...裁剪注解].map(([提及, 信息裁剪]) => [提及, { 信息裁剪 }])),
    }).校验表达覆盖()
  }

  public 导出快照(): 语用决策数据 {
    return structuredClone(this.数据)
  }

  public 创建注解节点(): 通用注解节点[] {
    return [
      {
        节点id: '礼貌策略节点',
        读取槽位: [],
        写入槽位: '礼貌策略',
        执行: () =>
          this.生成槽位<'礼貌策略'>((提及) => {
            let 项 = this.获得决策(提及)
            return { 面子威胁度: 项.面子威胁度, 策略: 项.礼貌策略 }
          }),
      },
      {
        节点id: '言语行为节点',
        读取槽位: ['礼貌策略'],
        写入槽位: '言语行为',
        执行: () =>
          this.生成槽位<'言语行为'>((提及) => {
            let 项 = this.获得决策(提及)
            switch (项.言语行为) {
              case '断言':
                return { 行为: '断言', 确定度: 项.情绪强度 }
              case '质问':
                return { 行为: '质问', 针对题元: '施事', 挑衅度: 项.情绪强度 }
              case '祈使':
                return { 行为: '祈使', 强迫度: 项.情绪强度 }
              case '感叹':
                return { 行为: '感叹', 情绪极性: '正面' }
              case '反讽':
                return { 行为: '反讽', 字面反转: true }
            }
          }),
      },
      {
        节点id: '信息裁剪节点',
        读取槽位: ['言语行为'],
        写入槽位: '信息裁剪',
        执行: () => this.生成槽位<'信息裁剪'>((提及) => this.构造裁剪(提及)),
      },
      {
        节点id: '词汇映射节点',
        读取槽位: ['信息裁剪'],
        写入槽位: '词汇映射',
        执行: () =>
          this.生成槽位<'词汇映射'>((提及) => {
            let 项 = this.获得决策(提及)
            return {
              谓词目标词: 项.谓词目标词,
              实体目标词表: new Map(
                Object.values(this.ir.获得内容().获得命题语义(提及.命题).论元表).flatMap((实体) => {
                  let 替换 = 项.实体词替换.find((值) => 值.原概念 === 实体.概念原型)
                  return 替换 === undefined ? [] : [[实体, 替换.目标词] as const]
                }),
              ),
            }
          }),
      },
      {
        节点id: '韵律封装节点',
        读取槽位: ['言语行为', '词汇映射'],
        写入槽位: '韵律封装',
        执行: (输入) =>
          this.生成槽位<'韵律封装'>((提及) => ({
            句首挂件: null,
            句尾助词: null,
            目标字数区间: this.风格.典型句长区间,
            结尾标点: 输入.已有注解.get(提及)?.言语行为?.行为 === '质问' ? '？' : this.风格.偏好结尾标点,
          })),
      },
    ]
  }

  private 获得决策(提及: 命题提及): 语用决策数据['提及决策'][number] {
    let 决策 = this.决策表.get(提及)
    if (决策 === undefined) throw new Error(`缺少语用决策：${提及.key}`)
    return 决策
  }

  private 构造裁剪(提及: 命题提及): 标准注解映射['信息裁剪'] {
    let 项 = this.获得决策(提及)
    return {
      保留该提及: 项.保留该提及,
      省略题元列表: 项.省略题元列表,
      并入目标提及: 项.并入目标提及key === null ? null : this.ir.获得话语().获得提及(项.并入目标提及key),
    }
  }

  private 生成槽位<K extends keyof 标准注解映射>(
    构造: (提及: 命题提及) => 标准注解映射[K],
  ): Map<命题提及, 标准注解映射[K]> {
    return new Map(
      this.ir
        .获得话语()
        .获得提及列表()
        .map((提及) => [提及, 构造(提及)]),
    )
  }
}

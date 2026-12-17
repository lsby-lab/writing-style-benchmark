import {
  整篇直出流水线,
  跳过流水线,
  逐段生成流水线,
  type IR流水线模型配置,
  type IR流水线配置,
  type 人设参数配置,
  type 可序列化IR流水线配置,
  type 可选风格参数配置,
  type 模型调用记录,
  type 流水线调试详情,
  type 理论执行轨迹,
  type 风格参数配置,
} from '@lsby/writing-style-benchmark-ir-pipeline'
import { 生成实现, type 生成输入 } from '../../../base/generative.js'

export { 整篇直出流水线, 跳过流水线, 逐段生成流水线 }
export type {
  IR流水线模型配置,
  IR流水线配置,
  人设参数配置,
  可序列化IR流水线配置,
  可选风格参数配置,
  模型调用记录,
  流水线调试详情,
  理论执行轨迹,
  风格参数配置,
}

export type IR流水线策略 = '整篇直出' | '逐段生成' | '跳过流水线'

/** 基准侧的 IR 流水线适配器：将独立发包的流水线引擎接入 benchmark 的生成实现体系。 */
export class 基准IR流水线 extends 生成实现 {
  public readonly 名称: string
  public readonly 说明: string
  public override readonly 配置: 可序列化IR流水线配置
  private readonly 内部实现: 整篇直出流水线 | 逐段生成流水线 | 跳过流水线

  public constructor(配置: IR流水线配置 = {}, 策略: IR流水线策略 = '整篇直出') {
    super()
    switch (策略) {
      case '逐段生成':
        this.内部实现 = new 逐段生成流水线(配置)
        break
      case '跳过流水线':
        this.内部实现 = new 跳过流水线(配置)
        break
      case '整篇直出':
        this.内部实现 = new 整篇直出流水线(配置)
        break
    }
    this.名称 = this.内部实现.名称
    this.说明 = this.内部实现.说明
    this.配置 = this.内部实现.配置
  }

  public async 生成正文(输入: 生成输入): Promise<string> {
    return this.内部实现.生成正文(输入)
  }
}

// 这里决定使用什么流水线
export let IR流水线实现 = 基准IR流水线

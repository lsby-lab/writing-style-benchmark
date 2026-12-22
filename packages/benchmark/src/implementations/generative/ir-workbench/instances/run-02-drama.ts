import { 生成运行入口 } from '../../../../base/generative.js'
import { 获得环境配置, 要求 } from '../../../../engine/env/env.js'
import 题目 from '../../../../questions/tasks/T03.js'
import { IR写作实现 } from '../index.js'

/** 实例 02：用 IR 写作流水线完成题目 T03（短剧片段）。 */
export class 实例02_短剧片段 extends 生成运行入口 {
  public constructor() {
    let 环境 = 获得环境配置()
    super({
      题目,
      实现: new IR写作实现({
        模型: {
          baseUrl: 要求(环境.OPENKODO_BASE_URL, 'OPENKODO_BASE_URL'),
          apiKey: 要求(环境.OPENKODO_API_KEY, 'OPENKODO_API_KEY'),
          model: 要求(环境.OPENKODO_MODEL, 'OPENKODO_MODEL'),
          附加请求参数: { enable_thinking: false },
          最大并发: 4,
        },
      }),
    })
  }
}

await new 实例02_短剧片段().运行()

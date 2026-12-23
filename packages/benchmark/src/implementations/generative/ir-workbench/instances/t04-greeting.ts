import { 生成运行入口 } from '../../../../base/generative.js'
import { 获得环境配置, 要求 } from '../../../../engine/env/env.js'
import { 写作题目 } from '../../../../questions/question.js'
import { IR写作实现 } from '../index.js'

/** T04：早上打招呼。 */
export class 实例_T04_早上打招呼 extends 生成运行入口 {
  public constructor() {
    let 环境 = 获得环境配置()
    super({
      题目: new 写作题目({
        编号: 'T04',
        标题: '早上打招呼',
        类型: 'dialogue',
        要求: '早上进办公室，和工位旁边的同事打个招呼。写出这句招呼本身。\n\n只输出说出口的话，不加标题、不加说明，40 字以内。',
        最少字数: 1,
        最多字数: 40,
      }),
      实现: new IR写作实现({
        模型: {
          baseUrl: 要求(环境.OPENKODO_BASE_URL, 'OPENKODO_BASE_URL'),
          apiKey: 要求(环境.OPENKODO_API_KEY, 'OPENKODO_API_KEY'),
          model: 要求(环境.OPENKODO_MODEL, 'OPENKODO_MODEL'),
          附加请求参数: { enable_thinking: false },
        },
      }),
    })
  }
}

await new 实例_T04_早上打招呼().运行()

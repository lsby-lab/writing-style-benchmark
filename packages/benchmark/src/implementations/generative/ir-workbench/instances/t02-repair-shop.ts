import { 生成运行入口 } from '../../../../base/generative.js'
import { 获得环境配置, 要求 } from '../../../../engine/env/env.js'
import { 写作题目 } from '../../../../questions/question.js'
import { IR写作实现 } from '../index.js'

/** T02：短散文（楼下的修车铺）。 */
export class 实例_T02_楼下的修车铺 extends 生成运行入口 {
  public constructor() {
    let 环境 = 获得环境配置()
    super({
      题目: new 写作题目({
        编号: 'T02',
        标题: '楼下的修车铺',
        类型: 'article',
        要求: '写一篇短散文，写小区楼下一家开了很多年的修车铺，和修车的那位师傅。可以写自己和它的交集、看到的日常，也可以写它最近的变化。\n\n题目自拟，正文 600～900 字。第一行是标题，之后是正文。',
        最少字数: 600,
        最多字数: 900,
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

await new 实例_T02_楼下的修车铺().运行()

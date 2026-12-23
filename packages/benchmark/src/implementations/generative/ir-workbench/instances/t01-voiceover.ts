import { 生成运行入口 } from '../../../../base/generative.js'
import { 获得环境配置, 要求 } from '../../../../engine/env/env.js'
import { 写作题目 } from '../../../../questions/question.js'
import { IR写作实现 } from '../index.js'

/** T01：科普口播（微波炉为什么不能热鸡蛋）。 */
export class 实例_T01_科普口播 extends 生成运行入口 {
  public constructor() {
    let 环境 = 获得环境配置()
    super({
      题目: new 写作题目({
        编号: 'T01',
        标题: '微波炉为什么不能热鸡蛋',
        类型: 'dialogue',
        要求: '写一段科普短视频的口播稿，由一位 UP 主对着镜头讲给观众听：带壳的鸡蛋为什么不能直接放进微波炉加热，以及想用微波炉热鸡蛋该怎么做。讲清楚原理，听起来像人在说话，而不是在念稿。\n\n口播稿 300～500 字，只输出口播正文，不加标题。',
        最少字数: 300,
        最多字数: 500,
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

await new 实例_T01_科普口播().运行()

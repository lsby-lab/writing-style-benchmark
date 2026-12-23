import { 生成运行入口 } from '../../../../base/generative.js'
import { 获得环境配置, 要求 } from '../../../../engine/env/env.js'
import { 写作题目 } from '../../../../questions/question.js'
import { IR写作实现 } from '../index.js'

/** T06：外卖评价。 */
export class 实例_T06_外卖评价 extends 生成运行入口 {
  public constructor() {
    let 环境 = 获得环境配置()
    super({
      题目: new 写作题目({
        编号: 'T06',
        标题: '外卖评价',
        类型: 'dialogue',
        要求: '写一条外卖平台上的差评，口吻是一个嘴很损但说话讲理的年轻人：点了一份黄焖鸡米饭，送到时汤洒了一半，米饭是夹生的，商家备注里写的“不要香菜”也没照做。\n\n评价 80～200 字，只输出评价正文，不加标题。',
        最少字数: 80,
        最多字数: 200,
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

await new 实例_T06_外卖评价().运行()

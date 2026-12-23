import { 生成运行入口 } from '../../../../base/generative.js'
import { 获得环境配置, 要求 } from '../../../../engine/env/env.js'
import { 写作题目 } from '../../../../questions/question.js'
import { IR写作实现 } from '../index.js'

/** T03：短剧片段（退租）。 */
export class 实例_T03_退租短剧 extends 生成运行入口 {
  public constructor() {
    let 环境 = 获得环境配置()
    super({
      题目: new 写作题目({
        编号: 'T03',
        标题: '退租',
        类型: 'dialogue',
        要求: '写一段短剧片段。场景：合租的两个室友，其中一个打算提前退租，晚上在客厅跟另一个人开口，房东恰好打来电话。出场人物两到三人，各人说话方式要听得出区别。需要交代场景和动作时用舞台说明。\n\n正文 400～700 字，只输出剧本正文，不加标题。',
        最少字数: 400,
        最多字数: 700,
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

await new 实例_T03_退租短剧().运行()

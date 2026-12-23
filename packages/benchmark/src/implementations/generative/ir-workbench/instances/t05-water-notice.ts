import { 生成运行入口 } from '../../../../base/generative.js'
import { 获得环境配置, 要求 } from '../../../../engine/env/env.js'
import { 写作题目 } from '../../../../questions/question.js'
import { IR写作实现 } from '../index.js'

/** T05：停水通知改写。 */
export class 实例_T05_停水通知 extends 生成运行入口 {
  public constructor() {
    let 环境 = 获得环境配置()
    super({
      题目: new 写作题目({
        编号: 'T05',
        标题: '停水通知',
        类型: 'rewrite',
        要求: '把下面这则物业通知改写成发在业主群里的消息，让大家愿意看完并记住要做什么。事实一项都不能改，也不能添加原文没有的信息。\n\n原文：\n\n尊敬的各位业主：因市政供水管网改造施工，本小区将于本周六上午8:00至下午18:00暂停供水，届时1至6号楼全部停水。请各位业主提前做好储水准备，并在停水期间关闭家中水龙头，以免恢复供水时造成跑水。恢复供水初期水质可能浑浊，请放水片刻后再使用。由此带来的不便，敬请谅解。物业服务中心。\n\n第一行是标题，之后是消息正文，正文 120～300 字。',
        最少字数: 120,
        最多字数: 300,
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

await new 实例_T05_停水通知().运行()

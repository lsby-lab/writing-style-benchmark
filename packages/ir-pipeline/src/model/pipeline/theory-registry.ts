import { 评价理论定义 } from '../theories/appraisal-theory.js'
import { 内容理论定义 } from '../theories/content-theory.js'
import { 信息结构理论定义 } from '../theories/information-structure-theory.js'
import { 信息裁剪理论定义 } from '../theories/information-trimming-theory.js'
import { 词汇映射理论定义 } from '../theories/lexical-mapping-theory.js'
import { 叙事结构理论定义 } from '../theories/narrative-structure-theory.js'
import { 礼貌理论定义 } from '../theories/politeness-theory.js'
import { 韵律理论定义 } from '../theories/prosody-theory.js'
import { 语域理论定义 } from '../theories/register-theory.js'
import { 修辞扩展理论定义 } from '../theories/rhetorical-expansion-theory.js'
import { 言语行为理论定义 } from '../theories/speech-act-theory.js'
import { 言语呈现理论定义 } from '../theories/speech-presentation-theory.js'
import { 话轮理论定义 } from '../theories/turn-taking-theory.js'
import type { 理论定义, 理论标识 } from '../theories/type/theory-types.js'

/** 执行器总是先用理论自己的参数 Schema 校验参数再调用执行，因此登记时可以擦除参数类型。 */
function 登记<参数>(定义: 理论定义<参数>): 理论定义<unknown> {
  return 定义 as unknown as 理论定义<unknown>
}

/** 流水线可用的全部理论，按讲述由内到外的大致层次排列；规划提示中的理论说明也按此顺序给出。 */
export let 全部理论定义: readonly 理论定义<unknown>[] = [
  登记(内容理论定义),
  登记(叙事结构理论定义),
  登记(话轮理论定义),
  登记(言语呈现理论定义),
  登记(语域理论定义),
  登记(礼貌理论定义),
  登记(言语行为理论定义),
  登记(评价理论定义),
  登记(信息裁剪理论定义),
  登记(修辞扩展理论定义),
  登记(信息结构理论定义),
  登记(词汇映射理论定义),
  登记(韵律理论定义),
]

export let 理论标识列表 = 全部理论定义.map((定义) => 定义.说明书.标识) as [理论标识, ...理论标识[]]

/** 按标识取理论定义；参数类型由调用方用参数 Schema 校验后传入。 */
export function 获得理论定义(标识: 理论标识): 理论定义<unknown> {
  let 定义 = 全部理论定义.find((值) => 值.说明书.标识 === 标识)
  if (定义 === undefined) throw new Error(`未注册的理论：${标识}`)
  return 定义
}

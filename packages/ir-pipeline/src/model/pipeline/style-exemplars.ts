import type { 风格参数配置 } from '../runtime/config.js'

/** 编译表层渲染阶段的风格示范提示；未传入风格例句时返回空字符串。 */
export function 编译渲染例句提示(风格: 风格参数配置): string {
  let 例句列表 = 风格.风格例句
  if (例句列表 === undefined || 例句列表.length === 0) return ''
  return [
    '【表层语感示范（仅参考句法节奏、语气与修饰方式，切勿照搬内容或词面）】',
    ...例句列表.map((例句) => `- ${例句}`),
  ].join('\n')
}

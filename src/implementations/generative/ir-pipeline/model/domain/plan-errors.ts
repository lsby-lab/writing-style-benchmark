export type 规划问题 = Readonly<{ 位置: string; 原因: string }>
/** 规划错误保存同一份输入中可确定的领域问题，供规划模型一次修复。 */
export class 规划错误 extends Error {
  public readonly 问题列表: readonly 规划问题[]
  public constructor(问题: readonly 规划问题[]) {
    super(问题.map((项) => `${项.位置}：${项.原因}`).join('\n'))
    this.问题列表 = Object.freeze(问题.map((项) => Object.freeze({ ...项 })))
  }
}

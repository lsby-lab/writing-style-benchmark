import { MCP运行入口 } from '../../../base/prompt-based.js'
import { 场景适配实现 } from './index.js'

/** 场景适配MCP入口包含该方案的服务配置，并支持启动参考服务。 */
export class 场景适配MCP入口 extends MCP运行入口 {
  public constructor() {
    super(new 场景适配实现())
  }
}

await new 场景适配MCP入口().启动()

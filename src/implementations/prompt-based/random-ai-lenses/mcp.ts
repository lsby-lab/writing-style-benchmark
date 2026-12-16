import { MCP运行入口 } from '../../../base/prompt-based.js'
import { 获得环境配置 } from '../../../engine/env/env.js'
import { 随机抽句AI透镜实现 } from './index.js'

/** 随机抽句AI透镜MCP入口包含该方案的服务配置，并支持启动参考服务。 */
export class 随机抽句AI透镜MCP入口 extends MCP运行入口 {
  public constructor() {
    let 环境 = 获得环境配置()
    super(
      new 随机抽句AI透镜实现({
        抽取数量: 30,
        随机种子: 42,
        分析模型: {
          地址: 环境.LOCAL_GPT_OSS_20B_BASE_URL,
          密钥: 环境.LOCAL_GPT_OSS_20B_API_KEY,
          模型: 环境.LOCAL_GPT_OSS_20B_MODEL,
          是否支持函数调用: true,
        },
      }),
    )
  }
}

await new 随机抽句AI透镜MCP入口().启动()

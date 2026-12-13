import { MCP运行入口 } from '../base.js'
import { 随机抽句AI透镜实现 } from './index.js'

/** 随机抽句AI透镜MCP入口包含该方案的服务配置，并支持启动参考服务。 */
export class 随机抽句AI透镜MCP入口 extends MCP运行入口 {
  public constructor() {
    super(
      new 随机抽句AI透镜实现({
        抽取数量: 30,
        随机种子: 42,
        分析模型: { 地址: 'http://127.0.0.1:11434/v1', 密钥: 'ollama', 模型: 'gpt-oss-20b', 是否支持函数调用: true },
      }),
    )
  }
}

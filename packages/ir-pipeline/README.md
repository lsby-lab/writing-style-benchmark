# IR 写作实现（`ir-pipeline`）

`ir-pipeline` 是一个基于**统一中间表示（IR）+ 平权语言学理论 + 按需规划流水线**的受控写作框架。

## 核心架构

- **中间表示（`src/model/ir/`）**：
  - `ir.ts` 定义贯穿全流程的统一 IR 结构与行多态叠加辅助（`叠加IR`），允许在流水线过程中逐步扩展或调整中间表示。
  - `content-model.ts`、`discourse-plan.ts` 与 `body-candidate.ts` 各自在构造期守住领域不变量（时间无环、参照归属、回忆返回、片段覆盖等），遇到非法状态立即报错。
- **平权语言学理论（`src/model/theories/`）**：
  - 所有理论遵循统一的行多态契约：声明所需的前置 IR 能力与专属配置，仅返回自身新增的切片产出。
  - 各理论自包含自身的 Prompt 与 Zod Schema 校验，不依赖外部大一统决策包装。
- **先规划后执行（`src/model/planned/`）**：
  - `规划写作运行器` 先让模型决定启用哪些理论及其参数，再按依赖顺序执行理论、单独成文，并按句长区间检查断句。
  - 调用方指定的参数由代码原样覆盖到计划上，值为 `null` 的部分由模型补全。
  - `参考例句` 只用于规划参数。内容规划与成文只能读到计划中的选项和数字，例句的内容不会进入正文。
- **写作工作台（`src/model/autonomous/`）**：
  - `写作IR工作台` 把每个理论暴露为独立工具，由外部智能体通过 MCP 自行调用。
- **渲染（`src/model/render/`）**：将中间表示编译为逐片段的渲染清单与成文提示。

## 使用

```ts
let 运行器 = new 规划写作运行器({ baseUrl, apiKey, model })
let 结果 = await 运行器.运行({ 写作任务, 题目类型: 'article', 人设, 理论, 参考例句 })
```

`src/index.ts` 导出运行器、工作台、参数 Schema 与配置类型；二进制入口 `ir-pipeline-autonomous-mcp` 启动工作台 MCP 服务。

## 测试与检查

```powershell
pnpm test
pnpm check:all
```

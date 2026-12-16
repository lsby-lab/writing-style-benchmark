# IR 写作实现（`ir-pipeline`）

`ir-pipeline` 是一个基于**统一中间表示（IR）+ 平权语言学理论 + 自由编排流水线**的受控写作框架。

## 核心架构

- **中间表示（`src/model/ir/`）**：
  - `ir.ts` 定义贯穿全流程的统一 IR 结构与行多态叠加辅助（`叠加IR`），允许在流水线过程中逐步扩展或调整中间表示。
  - `content-model.ts`、`discourse-plan.ts` 与 `body-candidate.ts` 各自在构造期守住领域不变量（时间无环、参照归属、回忆返回、片段覆盖等），遇到非法状态立即报错。
- **平权语言学理论（`src/model/theories/`）**：
  - 所有理论遵循统一的行多态契约：声明所需的前置 IR 能力与专属配置，仅返回自身新增的切片产出。
  - 各理论自包含自身的 Prompt 与 Zod Schema 校验，不依赖外部大一统决策包装。
- **流水线、会话与渲染（`src/model/pipeline/` 与 `src/pipelines/`）**：
  - `ir-planner.ts` 封装共用的基础 IR 构造与平权语言学理论规划主干。
  - `IR流水线基类` 提供运行时配置、受控 JSON 模型调用、理论执行轨迹记录与调试落盘；各具体流水线策略负责不同的表层成文方式，最终交由 `render-manifest.ts` 编译渲染清单并生成正文。
  - `IR写作会话` 将同一规划与校验闭环封装为无外部模型依赖的状态机，供反向委托 MCP 服务调用。

## 目录结构与运行

- `src/index.ts`：导出流水线策略、会话状态机与配置类型，并别名导出默认流水线 `IR流水线实现`。
- `src/delegated-mcp.ts`：导出并启动 `反向委托IR写作MCP服务`（对应二进制入口 `ir-pipeline-mcp`）。
- `tests/`：存放 `*.test.ts` 单元测试与模拟生成测试；`test-support/` 存放测试辅助构造函数。

## 测试与检查

```powershell
pnpm test
pnpm check:all
```

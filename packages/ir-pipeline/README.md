# IR 写作实现（`ir-pipeline`）

`ir-pipeline` 是一个基于**统一中间表示（IR）+ 平权语言学理论 + 自由编排流水线**的受控写作框架。

## 核心架构

- **中间表示（`model/ir/`）**：
  - `ir.ts` 定义贯穿全流程的统一 IR 结构与行多态叠加辅助（`叠加IR`），允许在流水线过程中逐步扩展或调整中间表示。
  - `content-model.ts`、`discourse-plan.ts` 与 `body-candidate.ts` 各自在构造期守住领域不变量（时间无环、参照归属、回忆返回、片段覆盖等），遇到非法状态立即报错。
- **平权语言学理论（`model/theories/`）**：
  - 所有理论（`内容构建理论`、`话语组织理论`、`礼貌策略理论`、`言语行为理论`、`信息裁剪理论`、`词汇映射理论`、`韵律封装理论`）遵循统一的行多态契约：声明所需的前置 IR 能力与专属配置，仅返回自身新增的切片产出。
  - 各理论自包含自身的 Prompt 与 Zod Schema 校验，不依赖外部大一统决策包装。
- **流水线与渲染（`model/pipeline/` 与 `pipelines/`）**：
  - `IR流水线基类` 仅提供运行时配置、受控 JSON 模型调用、理论执行轨迹记录与调试落盘。
  - `整篇直出流水线` 与 `逐段生成流水线` 各自自由组装理论并推进 IR，最终交由 `render-manifest.ts` 编译渲染清单并生成正文。

## 目录结构与运行

- `index.ts`：导出流水线策略与配置类型，并别名导出默认流水线 `IR流水线实现`。
- `mcp.ts`：导出并启动 `IR流水线MCP入口`。
- `instances/`：存放独立可运行的预设风格实例，可直接通过 `pnpm exec tsx <实例路径>` 运行。
- `tests/`：存放 `*.test.ts` 单元测试与模拟生成测试；`test-support/` 存放测试辅助构造函数。

## 测试与检查

```powershell
pnpm exec tsx --test src/implementations/generative/ir-pipeline/tests/*.test.ts
pnpm check:all
```

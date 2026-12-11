# ADR-0006: 命令行与桌面端统一经进程内 SDK 调用，Agent 由按实例的上下文传递

## Status
Accepted

## Date
2026-12-11（agent-adapter-sdk，PR Jin-sjh/skill-registry#2；详细设计见 `.viberigor/changes/archive/2026-12-11-agent-adapter-sdk/design.md` 的 D1、D2、D4、D5）

## Context
改动前，命令行（`src/index.ts`）与桌面端（`src/electron/api.ts`）各自拼装同步、场景切换和 harness 流程。当前 Agent 在模块加载时由 `agent.ts` 从 `--agent` 或 `SKILLS_AGENT` 求值，写回环境变量，`config.ts` 再据此算出路径常量。一个进程只能服务一个 Agent，测试要靠重置模块隔离，桌面端切换 Agent 也只能经环境变量。后续的“一套场景同时作用于多个 Agent”和桌面端重做都需要先解决这一点。

## Decision
- 新增进程内 TypeScript 库，包入口 `exports["."]` 指向 `dist/sdk/index.js`。核心是 `createClient({ agent, home?, env?, platform?, projectRoot? })`。client 按能力分组：`agent`、`sync`、`links`、`settings` 为稳定接口；`scene`、`registry`、`harness`、`mcp`、`doctor` 标为 `@experimental`。
- `buildContext` 是纯函数，路径只由参数决定，不读当前目录。服务层函数显式接收上下文。进程全局（`process.cwd()`、`homedir()`、`process.env`、`process.argv`）只在入口文件读取，其他文件只能作为可选参数的缺省值读取，任何文件都不在模块加载时读取。`test/static-guards.test.ts` 强制这条规则。
- 结果结构化返回：动作是 `{ code, message, path?, label? }`，`message` 与原来的输出句子逐字相同；业务失败用 `status` 表示，I/O 与解析错误抛带错误码的 `SdkError`。
- 命令行和桌面端都只经 client 调用，各自负责渲染。所有命令支持 `--json`，输出 SDK 的返回结构。
- 默认 Agent 由叶子模块 `agents/resolve.ts` 决定，命令行与桌面端共用：显式指定 > 记住的选择（仅桌面端）> 第一个检测到的 Agent > `workbuddy`。

## Alternatives Considered
- 保留全局常量，测试里用 `vi.resetModules()` 隔离：无法在一个进程里同时持有两个 Agent。否决。
- 做成持有可变状态的类：两个 client 容易共享隐式缓存，也更难测。否决，改用无状态函数加显式上下文。
- 起一个本地服务进程，命令行与桌面端经 IPC 或 HTTP 调用：多一个进程和协议，当前只有本机单用户，收益不抵成本。否决。

## Consequences
- 同一进程可以同时为多个 Agent 创建 client，测试不再依赖模块重置。
- 业务流程只有一份；改动流程时不再需要同时核对 `index.ts` 和 `api.ts`。
- SDK 的稳定分组成为对外契约，改签名需要兼容处理；实验分组会在 `registry-foundation`、`scene-model` 中重写。
- 命令行默认 Agent 改为按检测选择，没有 `~/.workbuddy` 的机器上结果可能变化；可用 `--agent` 或 `SKILLS_AGENT` 固定。

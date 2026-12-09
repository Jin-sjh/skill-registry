---
modules: [src/service/agents.ts, src/electron/main.ts, src/electron/api.ts, src/agent.ts, public/ui.js]
tags: [electron, 启动顺序, 模块加载副作用, 沙箱走查, windows, 一致性测试]
problem_type: 架构
---

# 经验记录：桌面端 Agent 识别

## 现象

桌面端的 Agent 在 `src/agent.ts` 模块加载时就被固定（只读 `--agent` 与 `SKILLS_AGENT`，否则 `workbuddy`），`config.ts` 的路径常量和 `api.ts` 都依赖它。要让桌面端“检测、选择、记住”，Agent 必须在这些模块加载之前确定，运行中不能热切换。

## 根因

模块加载时的全局状态没有第二次求值的机会。所以不是“切换 Agent”，而是“启动前决定 Agent，切换靠重启”。

## 失败的尝试

- 设计初稿里应用重启后环境变量 `SKILLS_AGENT`（上一次由应用写下）被新进程继承，会被当成用户显式指定，记住的选择被忽略、界面再也不能切换。独立设计评审发现了这个“自锁”，用 `SKILLS_AGENT_BY_APP` 标记区分应用写的值与用户自己设的值解决。
- 我自己写的测试没有覆盖 `--agent=`、`--agent ""` 这类退化输入，`explicitAgent` 与 `agent.ts` 的解析在这些输入上不一致；独立代码审查才发现。两处解析无法共享（`agent.ts` 有加载副作用），只能靠“一致性测试 + 覆盖退化输入”约束。
- 用 shell 的 heredoc 加 `node -e` 改含模板字符串与反斜杠的 JS，转义反复出错，一次把错误文案改成了空；改用 Edit 工具直接改文件就没有这个问题。

## 有效的方案

- `main.ts` 顶层依次：设置选择文件路径、解析启动 Agent、非显式时写 `SKILLS_AGENT` 与标记、再 `await import('./api.js')`；`main.ts` 不得静态引入 `api.js` 及其依赖链。
- 新模块 `src/service/agents.ts` 的传递依赖只允许 `profiles.ts` 与 Node 内置模块，用测试读取 import 闭包来守住；`main.ts` 的静态闭包同样用测试守住。
- 沙箱探针 `evidence/probe-startup.mjs`：真实启动 Electron，用 `--remote-debugging-port` 连 CDP 调 `window.api`，用 `--user-data-dir` 固定 `userData`，四个环境变量（`USERPROFILE`、`HOME`、`APPDATA`、`LOCALAPPDATA`）全部指到临时目录；结束时用 CDP 的 `Browser.close` 关闭自己启动的进程，不按进程名杀进程。这样 `relaunch` 的端到端行为也能自动验证。

## 验证证据

- 探针 9 个情形全部通过，含两次真实重启后再次切换（输出在 `evidence/probe-startup.txt`）。
- 一致性与闭包测试：`test/service-agents-boundary.test.ts`；故意在 `agents.ts` 或 `main.ts` 里加一行对 `agent.js`/`api.js` 的静态引入，对应测试失败，已撤销。
- 全量：139 通过、2 跳过（历史遗留的符号链接测试），29 条 CLI 基线无差异。

## 预防

提给用户审核，通过后写进项目规则：

1. 凡是在模块加载时固定的全局状态（如 Agent），任何“让用户选择它”的功能都要先问：选择发生在加载之前还是之后？之后就必须是重启。设计里要写清启动顺序，并有测试守住依赖闭包。
2. 应用写下并可能被自己重启后继承的环境变量，要带一个标记区分“应用写的”和“用户设的”。
3. 两份无法共享的解析逻辑，要有一致性测试，并且输入要包含空值、缺值、重复参数这类退化情形。
4. 手工走查结束后，核对产物（例如选择文件）是否真的出现，不能只凭一句“走查完成”判断操作发生过；缺的证据如实记，不替用户补。
5. 在 Windows 上走查 Electron：同时覆盖 `USERPROFILE`、`HOME`、`APPDATA`、`LOCALAPPDATA`，否则启动即崩溃（退出码 0x80000003）。

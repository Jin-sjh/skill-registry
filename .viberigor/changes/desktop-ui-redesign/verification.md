# 验证记录：desktop-ui-redesign

任务起点提交：67d4ffe（任务清单提交；其后第一个代码任务为 1.1）

## 任务验证

| 任务 | 运行的命令或检查 | 结果 | 备注 |
|---|---|---|---|
| 1.1 | `node evidence/walkthrough-ui.mjs --out <目录>` 连续运行两次，再用 `compare-walkthrough.mjs` 比对 | 30 步、缺失控件 0；两次逐步一致；退出后无残留 Electron 进程与临时目录 | 第一次比对发现路径与时间戳未归一化、确认框依赖 CDP 事件时序，已修后复测一致 |
| 1.2 | `walkthrough-ui.mjs --out evidence/before --shots` | 30 步、缺失控件 0、24 张截图、溢出 0 | 基准采于 `public/ui.js`（blob `ca5532a`，含 Agent 识别任务尚未提交的 setAgent 改动）、`ui.css`（`668d6e2`）、`ui.html`（`32962c8`）的工作区状态；Agent 识别任务确认不再改 `public/`，其提交后 `ui.js` 内容应不变，阶段 5 前用 `git hash-object` 核对 |
| 2.1 | `file public/ui.css`；`grep` 颜色字面量；`npm run build`；旧模板下 `walkthrough-ui.mjs --shots` 并与基准比对 | CRLF；颜色字面量只在变量块内（60 行之后无命中）；build 通过；30 步与基准一致，24 张截图溢出 0 | 旧模板配新样式已明显改善；浅色与深色截图目视检查了概览与 Harness |
| 2.2 | `node --check public/ui.js`；`git diff public/ui.js` 的 `call(` 无增减；`file` 核对 CRLF；改后 `walkthrough-ui.mjs --shots` 与基准比对 | 语法通过；CRLF；30 步与基准一致；24 张截图溢出 0；`style="` 在 ui.html 已清零，ui.js 仍余 15 处（留给 3.x 至 5.x） | Agent 识别任务已提交（b31c4ff），`ui.js` 基线 blob 仍为 `ca5532a`，基准有效；`flash` 与 `render` 的包装合并为单层 `.log`，反馈文本不变 |

| 3.1、3.2 | `node --check`；`git diff -U0 public/ui.js` 无 `call(` 行增减；改后走查与基准比对 | 30 步一致，24 张截图溢出 0；浅色深色目视检查概览 | Agent 区块保留来源标签、`ov_agent`、`data-installed`、`data-current`、`setAgent` 按钮、显式指定时禁用并说明；锁定与降级两种状态留到 6.2 用探针核对。`activeHarness` 改为 `esc()` 输出（原为原样输出） |

| 4.1、4.2 | `node --check`；`git diff -U0 public/ui.js` 无 `call(` 行增减；改后走查与基准比对 | 30 步一致，24 张截图溢出 0；目视检查技能页（浅色）与 MCP 页（深色 880×600） | `ui.js` 的 `style="` 命中从 15 降到 5（余下 5 处都在 Harness 页，留给 5.1）；MCP 新增表单改两列网格，字段与 `id` 不变 |

| 5.1 | `node --check`；`git diff -U0 public/ui.js` 无 `call(` 行增减；`grep -c 'style="'` ui.html、ui.js 均为 0；改后走查与基准比对 | 30 步一致（含 Harness 的 11 步），24 张截图溢出 0；目视检查 880×600 浅色 Harness 页 | 卡片内编辑组按场景、模型、MCP 分组，底部操作栏“切换、回滚”在左，“删除”靠右；动态 `id` 与 `data-*` 不变 |

| 6.1 | `walkthrough-ui.mjs --out evidence/after --shots`，`compare-walkthrough.mjs evidence/before evidence/after`；`git diff b31c4ff -- public/ui.js` 过滤 `call(`；`git diff 5c9cd84 -- package.json package-lock.json`；`grep` 外部引用 | 30 步与基准逐步一致（文件快照、反馈文本、确认框记录、缺失控件均无差异）；`call(` 行增减 0；`package.json` 与锁文件无变化；`public/` 里除 `ui.css`、`ui.js` 两个本地引用外无外部资源 | 基准用的 `ui.js` blob 即 b31c4ff 的 `ca5532a`，未变；`src/` 未被本任务修改 |
| 6.2 | `check-ui.mjs --out evidence/after-check`；`walkthrough-ui.mjs --shots` 的溢出检查 | 浅色、深色各六页的主要文字与控件对比度全部不低于 4.5:1（首次量取浅色主按钮 4.3、警告日志 4.38，已把浅色 `--accent` 改为 `#4560f5`、`--warn` 改为 `#8a5a00`，复测无低于 4.5 的项）；24 张截图（两种主题、1120×780 与 880×600）溢出 0；Agent 区块：正常（可选可点）、`--agent codex`（下拉与按钮禁用并显示说明）、getAgents 失败（无下拉与按钮，仍显示 7 张指标卡，首卡为当前 Agent） | 确认框取消、确认后禁用全部操作与重启未在本任务重测（`ui.js` 的 `onAction` 未改动，`git diff` 可核对；探针见 `desktop-agent-detection/evidence/probe-startup.txt`） |
| 6.3（部分） | `npm run build`；`npm test` | build 通过；14 个文件，139 通过、2 跳过，0 失败 | 跳过数仍为 2（symlink 权限用例，基线已记）；用户验收待做 |

## 规格一致性

待阶段 5。

## 回归验证

待阶段 5。

## 审查

| 意见 | 来源 | 处理 |
|---|---|---|

## QA

待阶段 5。

## 验收条件

待阶段 5。

## 未覆盖的范围

待阶段 5。

## 交付

待阶段 6。

本任务记下的范围外问题：无

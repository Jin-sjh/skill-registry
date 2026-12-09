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
| 6.2 | `check-ui.mjs --out evidence/after-check`；`walkthrough-ui.mjs --shots` 的溢出检查 | 浅色、深色各六页的主要文字与控件对比度全部不低于 4.5:1（首次量取浅色主按钮 4.3、警告日志 4.38，已把浅色 `--accent` 改为 `#4560f5`、`--warn` 改为 `#8a5a00`，复测无低于 4.5 的项）；24 张截图（两种主题、1120×780 与 880×600）溢出 0；Agent 区块：正常（可选可点）、`--agent codex`（下拉与按钮禁用并显示说明）、getAgents 失败（无下拉与按钮，仍显示 7 张指标卡，首卡为当前 Agent） | 确认框取消、确认后禁用全部操作与重启未在本任务重测（`ui.js` 的 `onAction` 未改动，`git diff` 可核对；探针见 `archive/2026-12-09-desktop-agent-detection/evidence/probe-startup.txt`） |
| 6.3 | `npm run build`；`npm test`（审查修复后在阶段 5 再跑一次，见回归验证）；用户验收 | build 通过；14 个文件 139 通过、2 跳过、0 失败；用户答复“改善了” | 跳过数仍为 2（symlink 权限用例，基线已记） |

## 规格一致性

本变更 `skip_specs: true`，无规格变更，按 `tasks.md` 与 `proposal.md`、`design.md` 手工核对（`vr-spec-verify` 对无规格变更的任务意义有限）。

| 项 | 结果 |
|---|---|
| `tasks.md` 11 个任务 | 全部已勾选，每个任务在上表有运行记录 |
| 控件 `id`（32 个）、`data-action`（21 个）、IPC 方法调用（29 处）、可见中文文案 | 用脚本对比 b31c4ff 与 HEAD 的 `ui.js`：集合完全相同 |
| `onAction` | `git diff b31c4ff..HEAD -- public/ui.js` 中无 `onAction`、`call(` 行改动 |
| 设计一致性 | 一处出入：设计 D4 的 `.feedback` 包装未实现（由 `.log.flash` 加 `.log` 的外边距达成同样间距），已删除 `ui.css` 中对应的死规则；设计未列出但新增的类：`.row.divided`、`.tip.flat`、`.form-grid`、`.btn.sm`、`td.end`、`.actions` |

结论：无 CRITICAL，无 WARNING。

## 回归验证

| 类别 | 命令 | 结果 | 新增失败 | 历史遗留 |
|---|---|---|---|---|
| 静态检查 | `npm run build`（tsc 严格模式） | 通过 | 0 | 0 |
| 单元 | `npm test` | 14 个文件，139 通过、2 跳过 | 0 | 2 跳过为 symlink 权限用例，基线已记 |
| 集成 | `walkthrough-ui.mjs` 对比改动前基准 | 30 步逐步一致，审查修复后复跑仍一致 | 0 | 0 |
| 兼容性回归 | Agent 识别探针 `probe-startup.mjs` | 9 个情形全部通过，含读取 `#ov_agent`、`setAgent` 按钮、`#panel .cards .card`、`#panel .tip` 的 (f)(g) | 0 | 0 |
| 端到端 | 沙箱真实 Electron 走查，浅色与深色、1120×780 与 880×600 共 24 张截图 | 溢出 0 | 0 | 0 |
| 性能与安全 | 静态核对 | 动态内容全部经 `esc()`；模板内联 `style=` 清零；无新增外部资源与依赖；对比度全部不低于 4.5:1（`check-ui.mjs`） | 0 | 0 |

`check-ui.mjs` 审查修复后第一次运行在“降级”情形的启动阶段出现一次未完成的等待（疑为上一轮 Electron 进程尚未释放调试端口），间隔 5 秒重跑通过，无低于 4.5:1 的项，三种 Agent 状态与之前一致。

## 审查

范围：`67d4ffe..HEAD` 对 `public/` 的改动（排除 b31c4ff）。审查由独立子 agent 只读完成。

| 意见 | 来源 | 处理 |
|---|---|---|
| `.field.wide`（240px）被后面同特异性的 `.row .field`（150px）覆盖，宽字段实际仍是 150，Agent 下拉长选项会被截断；与设计的 260px 也不一致（建议修） | 审查 agent，已核实成立 | 已修：改为 `.field.wide, .row .field.wide { min-width: 260px }` |
| `#nav button` 无禁用态样式，setAgent 确认后导航被禁用但视觉不变；`.btn.danger:hover` 的 filter 盖过禁用态（可忽略） | 审查 agent | 已修：加 `#nav button:disabled` 与 `.btn.danger:disabled`，与设计 D3 的禁用态口径对齐 |
| `.feedback` 在实现中未出现，ui.css 里是死规则（可忽略） | 审查 agent | 已删除该规则，设计偏差记在“规格一致性” |
| `ui.css` 是 LF、`ui.html` 与 `ui.js` 是 CRLF（可忽略） | 审查 agent | 不处理：仓库的索引里三者均为 LF，工作区按 autocrlf 显示为 CRLF，重构前即如此，不是本次引入 |
| `.tag a` 的 × 链接无 aria-label（旧结构，不算本次问题） | 审查 agent | 不处理，范围外；未记入问题清单（不影响功能，只是无障碍细节） |

## QA

用沙箱里的真实 Electron（临时用户目录，同时覆盖 `USERPROFILE`、`HOME`、`APPDATA`、`LOCALAPPDATA`，不触碰真实目录）走了六页的全部操作，并检查了 Agent 区块的三种状态（正常、`--agent codex` 显式指定、`getAgents` 失败降级）。未使用 Chrome DevTools MCP 的浏览器测试；用 CDP 直连 Electron 渲染进程代替。

## 验收条件

| 验收条件 | 证据 | 结论 |
|---|---|---|
| 1. 六页浅色深色截图，无溢出截断与对比度问题，880×600 无横向滚动 | `evidence/after/shots/` 24 张；`steps.json` 的 `shots` 溢出 0；`check-ui.mjs` 对比度无低于 4.5:1 的项 | 通过 |
| 2. 逐控件走查，IPC 与走查前一致 | `walkthrough-ui.mjs` 30 步，与 `evidence/before/` 的文件快照、反馈文本、确认框记录逐步一致（`compare-walkthrough.mjs`：全部 30 步一致） | 通过 |
| 3. `ui.js` 的 IPC 方法名与参数结构不变 | `git diff b31c4ff..HEAD -- public/ui.js` 无 `call(` 行改动；方法调用集合脚本比对相同 | 通过 |
| 4. 无新增运行时依赖，CSP 未放宽 | `package.json` 与锁文件无变化；`ui.html` 的 CSP 行未改；`public/` 只有 `ui.css`、`ui.js` 两个本地引用 | 通过 |
| 5. build 通过，测试不新增失败，跳过数不增加 | build 通过；139 通过、2 跳过、0 失败 | 通过 |
| 6. 用户认为观感明显改善 | 用户看过截图后答复“改善了” | 通过 |

## 未覆盖的范围

- 确认框取消之后的“确认后禁用全部操作并重启”链路没有在本任务重测：`onAction` 未改动，由 Agent 识别任务的探针与走查覆盖。
- 只在 Electron 33 的 Chromium 里验证，未在其他浏览器引擎验证（应用只在 Electron 中运行）。
- 用户是看截图后验收，没有在真实窗口里操作；系统明暗切换用 CDP 模拟，没有真的切换系统设置。
- 没有用 axe 或屏幕阅读器做无障碍测试，只做了对比度量取与结构核对。

## 交付

变更说明：桌面端界面整体重做。六个页面（概览、初始化、技能、Harness、MCP、诊断）换成新的版式与控件样式，提供浅色与深色两套主题并跟随系统明暗；功能、文案与所有操作保持不变。顺带修复概览页“激活 Harness”卡片的值没有转义（I-007）。不需要用户做任何升级操作，没有新增依赖。

| 步骤 | 状态 | 链接或说明 |
|---|---|---|
| 正式规格已同步 | 不适用 | `change.yaml` 设了 `skip_specs: true`，本变更不改变行为，没有规格变更 |
| PR | 已创建 | 用户于 2026-12-09 推送后在 GitHub 上创建：分支 `feature/desktop-redesign`（含三个相互依赖任务的 43 个提交，截至 ab2f679），目标 main；链接待补 |
| 合并 | 已合并 | 用户确认已合并到 main（2026-12-09 之后） |
| 发布 | 未做 | 同上 |
| 发布后验证 | 未做 | 同上 |

本任务记下的范围外问题：无新增。I-006（界面观感，即本任务）与 I-007（概览页 Harness 值未转义）均已修复，已回写 `.viberigor/issues.md`，无需再提交到问题跟踪。

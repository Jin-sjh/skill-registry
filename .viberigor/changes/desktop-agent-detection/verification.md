# 验证记录：desktop-agent-detection

## C4 界面静态对照（任务 4.2）

对照 `specs/desktop-agent-selection/spec.md` 中“概览页的 Agent 区块”的四个场景，逐条在 `public/ui.js` 中找实现：

| 场景 | 实现位置 | 结论 |
|---|---|---|
| 选择并确认 | `onAction` 的 `setAgent` 分支：`confirm()` 通过后立即 `querySelectorAll('button, select, input')` 全部禁用，并在面板顶部显示“正在重启应用，请稍候…”，再调用 `setAgent`；返回 `restart` 时保持禁用等待重启 | 有对应分支 |
| 取消确认 | 同一分支里 `if (!confirm(msg)) return;` 位于任何 `call` 之前，不调用 `setAgent`，也不禁用页面 | 有对应分支 |
| 显式指定时 | `agentControls`：`info.source === 'explicit'` 时下拉框与按钮带 `disabled`，旁边显示“去掉该指定后才能在这里切换”的说明 | 有对应分支 |
| 查询失败 | `viewOverview`：`call('getAgents').catch(() => null)`，且只在 `ag.ok` 且 `agents` 是数组时才生成 `agentInfo`；否则 `agentControls` 返回空串，当前 Agent 卡片仍显示 `d.agent`，其余卡片不受影响 | 有对应分支 |

确认文案：说明“不同 Agent 的技能与配置数据相互独立”；所选项 `data-installed` 为 0 时追加“未检测到该 Agent 的目录，切换后可能是一份空白数据”。

“查询失败”分支无法在真实应用里自动触发（`window.api` 由 `contextBridge` 暴露，页面里不能替换），只做了静态对照，请在 4.3 走查时留意。

## C4 沙箱自动检查（真实 Electron 渲染概览页）

`evidence/probe-startup.mjs` 增加情形 (f)(g)，输出见 `evidence/probe-startup.txt`，9 个情形全部通过：

- (f) 只有 `.claude` 时，概览页显示 7 张卡片，当前 Agent 卡片带“已检测到（未固定）”；下拉框可用，选中 `claude-code`，选项带“已检测到 / 未检测到目录”。
- (g) `--agent codex` 时，卡片带“由环境变量或参数指定”，下拉框与按钮均禁用，并显示说明。

## C4 沙箱走查（任务 4.3）

- 方式：用 `evidence/launch-sandbox.mjs` 启动（临时用户目录，预置 `.claude`、`.codex` 与 3 个 demo 技能），用户在窗口里操作。
- 用户反馈：先看了“技能”页，指出数据都是 demo（沙箱夹具，符合预期）、界面观感不佳（已记为 I-006，另起任务）；之后答复“走查完成，可以的”。**没有提供逐项结果。**
- 走查后检查沙箱目录：`AppData/Roaming/skill-registry-cli/` 下没有 `agent-choice.json`，说明这次走查中没有在界面里完成过一次“切换并重启”，所以“界面点击切换后重启并记住”这一条没有被用户在界面上亲手验证过。
- 该条由 `evidence/probe-startup.mjs` 情形 (e) 覆盖：通过真实 Electron 调用 `setAgent`，`claude-code -> codex -> claude-code`，每次都真实重启并按选择文件取值。确认框、禁用状态等界面交互只有静态对照和情形 (f)(g) 的页面渲染检查，没有人工点击的证据。
- 结论：用户已确认走查通过；上述缺口如实记录，是否需要补一次人工点击走查由用户决定。

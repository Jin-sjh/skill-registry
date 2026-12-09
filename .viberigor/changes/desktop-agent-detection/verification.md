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

## C5 全量回归与验收对照（任务 5.1）

运行于 C4 提交（937c452）之后的工作区，工作区干净。

- `npm run build`：通过。
- `npm test`：13 个文件，128 通过、2 跳过（与改动前相同的 2 个符号链接测试，跳过数不增加），无失败。
- CLI 基线：`capture.sh` 输出 29 条，与 `baseline-cli/out/` 逐文件无差异。
- `api-characterization.test.ts`、`api-harness-characterization.test.ts`：自提案起未改动，通过。
- I-001 复现仍在：`grep -rn I-001 src/` 命中 `src/index.ts`（两处）与 `src/service/harness.ts`。

| 验收 | 证据 | 结论 |
|---|---|---|
| 1 检测 | `test/service-agents.test.ts` “上级目录存在即为已检测到，不创建也不读取内容”：临时 HOME 建 `.claude`、`.codex`，只有 `claude-code`、`codex` 为真，前后文件列表相同；另有主目录例外、注入 `exists`、单项出错的用例 | 通过 |
| 2 `getAgents` | `test/api-agents.test.ts`：`current`、`profiles` 保留，新增 `source` 与 `agents[{name, installed, current}]`；别名 `claude`、未知名 `foo` 各一例 | 通过 |
| 3 取值顺序 | `test/service-agents.test.ts` 的 `resolveStartupAgent`：显式、记住、检测、默认四级，记住的名字无效时回退，自定义排在内置之后，应用写下的环境变量不算显式；探针 (a)(a2)(b)(c)(c2)(d) 在真实 Electron 中复核 | 通过 |
| 4 界面选择、重启、沿用 | 探针 (e)：真实 Electron，`claude-code -> codex -> claude-code`，每次重启后生效，选择文件按预期落在 `--user-data-dir`；探针 (f)(g)：真实页面渲染。**用户在界面上点击切换的人工验证没有留痕**，见上一节 | 部分通过：自动化覆盖，缺人工点击证据 |
| 5 只写一个文件 | `test/api-agents.test.ts` “成功：只写选择文件，其余文件哈希不变”；非规范名、显式来源、选当前项三种情形都不写文件 | 通过 |
| 6 回归 | 见上方构建、测试、CLI 基线、特征测试 | 通过 |

## 与 extract-shared-service 的 5b 的关系（任务 5.2）

用户对本次走查只答复“走查完成，可以的”，没有给出场景切换、订阅增删、`sync`、harness、MCP 各页的逐项结果，也没有证据显示这些操作被执行过。因此没有勾选 `extract-shared-service/tasks.md` 的 5.2，也没有改动它的 `verification.md`。该任务的 5b 仍为暂停状态。

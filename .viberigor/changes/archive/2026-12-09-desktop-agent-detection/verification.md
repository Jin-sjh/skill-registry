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

## 规格一致性（阶段 5 第 1 步）

只读对照 `tasks.md`、`spec.md`、`design.md` 与代码，不运行测试。

### Verification Report: desktop-agent-detection

| Dimension | Status |
|---|---|
| Completeness | 17/18 任务已勾选，第 18 个（5.2）已按用户决定移出本变更，剩余 17 个全部完成；5 项 ADDED 需求，均能在代码中找到 |
| Correctness | 5/5 需求有实现；15 个场景中 14 个有自动化测试或探针覆盖，1 个只有静态对照加探针渲染检查（见下） |
| Coherence | 基本遵循设计，2 处小偏差（见 SUGGESTION） |

#### CRITICAL

1. **未完成的任务：5.2 同步重构任务的 5b 界面走查。（已解决：用户决定移出本变更，`tasks.md` 已删除该任务并加了说明，5b 留在 `extract-shared-service`。）** 它依赖用户逐项走查 `extract-shared-service` 的各页面，用户只给了总体答复，没有逐项结果，所以没有勾选。这个任务本质上属于 `extract-shared-service` 的收尾，不是本变更的行为。建议：由用户决定（a）补做 5b 逐项走查后勾选，或（b）把 5.2 从本变更的 `tasks.md` 移出，5b 留在 `extract-shared-service` 里继续暂停。

#### WARNING（已处理）

1. `explicitAgent` 与 `agent.ts` 在 `--agent` 缺值时不一致：`agent.ts` 会继续看 `SKILLS_AGENT`，`src/service/agents.ts:41` 原来直接返回“没有”。已改为缺值时继续看环境变量，并在 `test/service-agents.test.ts` 与 `test/service-agents-boundary.test.ts` 各补用例，一致性测试里加了“缺值但有环境变量”“缺值且无环境变量”两种输入。`--agent=`（等号后为空）仍是已知的退化输入：`agent.ts` 会取到空字符串，本模块当作没有指定，不对齐，因为空名字没有意义。
2. `setAgent` 在显式来源时的错误文案没有说明“需要去掉显式指定”，与规格场景“显式指定时拒绝”不符。`src/electron/api.ts:288` 已改为“当前 Agent 由命令行参数或环境变量指定，需要去掉该指定后才能在界面中切换。”。

以上两处的代码与测试改动尚未提交，会在阶段 5 的审查修复里一并提交。

#### SUGGESTION（未处理）

1. 设计 D7 写成功时返回 `{ restart: true, agent: name }`，实现只返回 `{ restart: true }`。规格只要求“标明需要重启”，界面也不使用 `agent` 字段。建议把设计改成与实现一致，不改代码。
2. 设计 D8 的确认框与提示文案（“所有写入都是即时的，不会丢失”“正在切换并重启…”）与实现的文案略有出入，实现的文案同样满足规格。不影响行为。
3. 规格场景“重启后沿用并可再次切换”、概览页四个场景没有 vitest 用例，因为 `main.ts` 与 `ui.js` 依赖 Electron 运行时与页面环境；覆盖来自 `evidence/probe-startup.mjs` 的真实 Electron 情形 (e)(f)(g) 与 `verification.md` 的静态对照。“getAgents 失败降级”无法自动触发，只有静态对照。

#### Assessment

1 个 CRITICAL（任务 5.2 未完成）已按用户决定移出本变更，解决。2 个 WARNING 已修复待提交，3 个 SUGGESTION 不处理。需求覆盖本身没有缺口。

## 六类验证（阶段 5 第 2 步）

在含两处 WARNING 修复的当前工作区运行。仓库没有 CI 配置也没有 Git Hook，无可运行项。

| 类别 | 做法 | 结果 |
|---|---|---|
| 静态检查 | `npm run build`（`tsc` 加 preload 的 `tsc`） | 通过，无报错 |
| 单元 | `npm test` | 13 个文件，131 通过、2 跳过（历史遗留的 2 个符号链接测试，需要权限环境），0 失败；与基线相比新增 3 个文件、新增 36 条用例，无新增失败 |
| 集成 | `test/api-agents.test.ts`（dispatch 加临时 HOME）；`evidence/probe-startup.mjs` 真实启动 Electron | 测试通过；探针 9 个情形全部通过 |
| 兼容性回归 | `capture.sh` 的 29 条 CLI 基线与 `baseline-cli/out/` 逐文件比对；`api-characterization`、`api-harness-characterization` 不改断言 | 29 条无差异；两个特征测试通过 |
| 端到端 | 探针情形 (e)：真实应用中切换、重启、再切换；(f)(g)：真实页面渲染 | 通过；没有人工点击切换的证据（见 C4 走查一节） |
| 性能与安全 | 性能：每次 `getAgents` 对每个已知 Agent 做一次 `existsSync`，十来次，可忽略。安全：`setAgent` 只接受 `allProfiles()` 里的规范名，选择文件路径固定在 `userData` 下且不由调用方给出，写入走临时文件加 `rename`；读取时名字必须在名单内；界面里所有拼进 HTML 的值都经 `esc()` 转义；不执行外部命令 | 未发现问题；审查步骤会再独立看一遍 |

失败对照基线：本次没有失败；跳过的 2 个与基线一致，不是新增。

## 审查（阶段 5 第 3 步）

范围：`ad2a35e`（C1 之前的提交）到工作区。方式：独立子 agent 只读审查（不看我的结论，只给范围与目的），再由主执行者逐条回到代码核实后处理。

| # | 审查意见 | 核实 | 处理 |
|---|---|---|---|
| 1 | `ui.js`：确认后禁用整页控件，不重启的分支（选当前项、出错、异常）只重绘面板，导航与项目目录输入框一直被禁用 | 属实：导航和项目目录在面板之外，`render()` 不会重建它们 | 已修：记录被禁用的控件，不重启时恢复并移除提示；选中项就是当前 Agent 时不弹确认框，直接提示 |
| 2 | `--agent=`、`--agent ""`、`--agent= --agent x` 时 `agent.ts` 得到空字符串，`explicitAgent` 却继续扫描或看环境变量，两处不一致，空名字会落到 `~/skills` 之类的模板路径 | 属实；一致性测试漏了这几种输入 | 已修：两处都以第一个 `--agent` 为准，空值或缺值视为没有参数、转而看环境变量；`agent.ts` 的改动仅限空值。一致性测试补三种输入，另补 `explicitAgent` 单测 |
| 3 | 自定义 Agent 名含大写（如 `MyAgent`）时，`resolveProfile` 把输入转小写后与原名比较，永远匹配不上，落到模板路径，界面出现重复项，切换不生效 | 属实（原有缺陷，新流程会让用户走进来） | 已修：`resolveProfile` 比较时统一小写（`src/profiles.ts` 一行）；新增 `test/profiles-custom-case.test.ts`，撤掉修复时该测试失败 |
| 4 | 依赖闭包测试只管 `agents.ts`，没有防住 `main.ts` 被改回静态引入 `api.js` | 属实 | 已补：新测试遍历 `main.ts` 的静态 import 闭包，并断言 `api.js` 只出现在动态 import 里；临时加一行静态引入时测试失败，已撤销 |
| 5 | `isInstalled` 在上级是磁盘根目录、Windows 大小写不一致时误判为已检测到 | 部分属实：根目录和大小写属实；`~/Documents/skills`、相对路径、`~/.agents` 的共用问题设计里已列为已知的不精确 | 已修根目录与 Windows 大小写（补两条测试）；其余保持设计里的说明 |
| 6 | 重启前 100 毫秒内再次调用 `setAgent`，返回值与最终结果可能不一致 | 属实，但只有界面之外的脚本能触发 | 已修：`restarting` 为真时直接拒绝 `setAgent` |
| 疑 1 | 检测结果会被应用自己创建的目录影响（同步过一次后 `~/.workbuddy` 就存在了，workbuddy 永远排第一） | 设计 D4 已写明，是已接受的不精确 | 不处理 |
| 疑 2 | 来源为“已检测到（未固定）”时，想固定当前 Agent 只能先切走再切回，要重启两次 | 属实；规格明确要求“选当前不写、不重启” | 不处理，列入下面“未解决”，请用户决定是否改规格 |
| 疑 3 | 规格自相矛盾：“某一级的值不是已知 Agent 时忽略”与“`SKILLS_AGENT=foo` 使用 foo” | 属实，措辞问题：前者针对记住的选择，后者是显式指定（显式指定的未知名照常使用，与现有行为一致） | 不改代码；建议阶段 6 同步规格时把前一句限定为“记住的选择” |
| 疑 4 | 打包后 `argv.slice(2)` 会丢第一个参数 | 原有问题，目前没有打包配置 | 不处理 |
| 疑 5 | `SKILLS_AGENT_BY_APP` 可能掩盖用户恰好设成同值的显式设置 | 理论上可能，代码里没有子进程 | 不处理 |
| 疑 6 | 重启后环境变量是否继承没有独立验证 | 探针 (e) 在真实 Electron 里已验证；即使不继承，也只是按选择文件重新取值 | 无需处理 |
| 疑 7 | Windows 上杀毒软件占用时 `rename` 偶发 EPERM，没有重试 | 错误会返回界面，不会静默失败 | 不处理 |
| 另 | `ui.js` 概览页“激活 Harness”卡片的值没有转义（本次改动之外的原有问题） | 属实 | 记为 I-007，不在本任务里修 |

修复后重新运行：`npm run build` 通过；`npm test` 14 个文件，139 通过、2 跳过（新增 `profiles-custom-case`，另在已有测试文件里补了用例），0 失败；CLI 基线 29 条无差异；探针 9 个情形全部通过。

未解决（需要用户确认）：
- 疑 2：想固定“已检测到”的当前 Agent 需要切走再切回。是否改规格为“选当前且来源不是记住的选择时也写文件”，由用户决定。

## QA（阶段 5 第 4 步）

桌面应用按真实使用方式验证：`probe-startup.mjs` 在真实 Electron 里跑 9 个情形（取值顺序、端到端切换重启、概览页渲染），修复后重新运行全部通过；CLI 按 29 条基线命令实际运行，输出与退出码无差异。没有浏览器测试工具可用于桌面窗口，**未做人工点击验证**：ui.js 里“不重启时恢复控件”“选当前项直接提示”两条新分支只有静态检查和 `node --check`，没有自动化或人工运行证据（`getAgents` 失败降级同理）。

## 未覆盖的范围

- 界面点击切换、取消确认、不重启时恢复控件等交互没有人工运行证据。
- 打包后的应用（没有打包配置）。
- 真实用户目录下的行为（所有验证都在临时目录）。

## 交付（阶段 6）

### 规格同步

- 新能力 `desktop-agent-selection`：正式规格 `.viberigor/specs/desktop-agent-selection/spec.md` 已创建（此前 `.viberigor/specs/` 不存在），5 项需求、21 个场景，每项需求都有 SHALL 或 MUST，每个场景都有 WHEN 与 THEN，不含 delta 标题。
- 同步前按阶段 5 的实际交付修订了 delta：
  - 取值顺序一条：把“某一级的值不是已知 Agent 时忽略”限定为“记住的选择”，显式指定的名字不受名单限制（审查疑 3，与现有行为一致）。
  - 概览页一条：新增“选中的就是当前 Agent 时直接提示、不弹确认框”和“`setAgent` 不要求重启时恢复被禁用的操作”，对应新增两个场景（审查第 1 条的修复）。
- 前文写过 spec.md 有 15 个场景，那个数字是我当时数错了；以现在的 21 个为准（原 19 个加新增 2 个）。

### 变更说明（面向使用者）

- 桌面端不再固定使用 `workbuddy`：启动时按“命令行 `--agent` 或环境变量 `SKILLS_AGENT` → 界面里记住的选择 → 内置顺序中第一个在本机出现目录的 Agent → `workbuddy`”决定 Agent。已有 `~/.workbuddy` 的用户仍然得到 `workbuddy`。
- 概览页新增 Agent 区块：显示当前 Agent 及来源，下拉框列出全部 Agent 并标明“已检测到 / 未检测到目录”，“切换并重启”后应用自动重启并记住选择。不同 Agent 的数据相互独立。
- 检测只看目录是否存在，不读取、不创建任何目录；“已检测到”不等于已安装，目录可能被其他工具共用或由本工具自己创建。
- 记住的选择只存在应用自己的数据目录（Electron 的 `userData`）下的 `agent-choice.json`，不写入任何 Agent 的配置目录。
- 用 `--agent` 或 `SKILLS_AGENT` 启动时仍然优先，此时界面里的切换被禁用；去掉该指定后才能在界面切换。
- 升级注意：没有显式指定、也没有记住的选择时，“已检测到”的结果不会被固定，目录增减后默认 Agent 可能变化；想固定，在界面里选择一次。CLI 行为不变（CLI 基线 29 条无差异）。顺带修了自定义 Agent 名含大写字母时匹配不上的问题，以及 `--agent=` 空值的解析。

### 推送、PR、合并、发布

- 本地提交：C1 `d1126d1`、C2 `4f2c7a4`、C3 `3a2542b`、C4 `2b08622`、走查记录 `937c452`、C5 `a73d233`、阶段 5 修复 `b31c4ff`，另有提案、设计、规格与任务的文档提交。
- 推送、PR、合并、发布：**未做**。用户决定暂不推送（2026-12-09），原因：本地 `main` 领先 `origin/main` 的提交里混有其他任务和未完成的界面重做提交，需要用户另行决定推送范围。注意本地 `main` 领先 `origin/main` 33 个提交，其中包含 `extract-shared-service`、I-004 修复和界面重做会话的提交，推送 `main` 会把它们一起推上去。

### 范围外问题

- I-001 至 I-003（重构前已有的 CLI 问题）、I-004（preload，已修）、I-005（Agent 识别，本任务解决）、I-006（界面观感，已另起任务）、I-007（`activeHarness` 未转义，新增）：是否提交到问题跟踪系统，等推送与 PR 之后逐条请用户决定。

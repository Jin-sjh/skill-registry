# Tasks

## 1. C1 检测与启动解析模块（纯函数，不接入入口）

- [x] 1.1 在 `profiles.ts` 导出 `builtinAgentNames()`
  - Files: `src/profiles.ts`、`test/profiles.test.ts`
  - Steps: 先写失败测试（返回内置名且顺序为 workbuddy、codebuddy、claude-code、codex、gemini、copilot、trae，用户自定义覆盖内置名时名单不变）→ 实现 → 运行测试
  - Verify: `npx vitest run test/profiles.test.ts` 通过；`git diff src/profiles.ts` 只新增该导出，不改任何 profile 内容
- [x] 1.2 `src/service/agents.ts`：`explicitAgent` 与 `isInstalled` / `listAgents`
  - Files: `src/service/agents.ts`、`test/service-agents.test.ts`
  - Steps: 先写失败测试 → 实现。`explicitAgent`：`--agent x`、`--agent=x`、`SKILLS_AGENT` 有值且不等于 `SKILLS_AGENT_BY_APP` 才算显式，`--agent` 永远算显式。`isInstalled`：上级目录是否存在，上级恰为主目录时改查视图目录自身，`exists` 与 `home` 可注入。`listAgents`：按规范名标当前项，未知名追加末项，单项检测抛错按未检测到
  - Verify: `npx vitest run test/service-agents.test.ts` 通过，覆盖验收 1（临时 HOME 建 `.claude`、`.codex`，只有 `claude-code` 与 `codex` 为真，运行前后文件列表相同）、主目录例外、标记变量三种情形、别名与未知名
  - Depends on: 1.1
- [x] 1.3 `agents.ts`：`readChoice` / `writeChoice` 与启动解析、单例状态
  - Files: `src/service/agents.ts`、`test/service-agents.test.ts`
  - Steps: 先写失败测试 → 实现。读：不存在、损坏、非字符串、不在名单一律当作没有。写：临时文件加 `rename`，失败清理临时文件。`resolveStartupAgent` 返回 `{ name, source }`；`setStartupResolution`、`getStartupResolution`、`setChoiceFile`、`getChoiceFile` 未设置时返回 `undefined`
  - Verify: `npx vitest run test/service-agents.test.ts` 通过，覆盖验收 3（显式、记住、检测、默认四级，记住的名字无效时回退）、写入后目录里只有目标文件、写失败时无临时文件残留
  - Depends on: 1.2
- [x] 1.4 与 `agent.ts` 解析一致、依赖闭包的守护测试
  - Files: `test/service-agents-boundary.test.ts`
  - Steps: 写测试：(a) 用 `vi.resetModules()` 在不同 `process.argv`、环境变量组合下加载 `agent.ts`，其解析出的名字与 `explicitAgent` 一致；(b) 读取 `src/service/agents.ts` 与 `src/profiles.ts` 的 import，递归检查闭包不含 `agent`、`config`、`api`、`index`
  - Verify: `npx vitest run test/service-agents-boundary.test.ts` 通过；故意在 `agents.ts` 加一行对 `agent.js` 的 import 时该测试失败（确认后撤销）
  - Depends on: 1.3
- [x] 1.5 C1 检查点验证
  - Files: 无
  - Steps: 运行构建与全量测试，核对 CLI 基线
  - Verify: `npm run build` 通过；`npm test` 无新增失败、跳过数仍为 2；`capture.sh` 的 29 条 CLI 基线与 `baseline-cli/out/` 逐文件无差异；`git diff --stat` 只含 `src/profiles.ts`、`src/service/agents.ts` 与测试
  - No test needed: 本任务只汇总前面任务的验证
  - Depends on: 1.4

## 2. C2 接口：getAgents 与 setAgent

- [ ] 2.1 `getAgents` 新增 `source` 与 `agents`
  - Files: `src/electron/api.ts`、`test/api-agents.test.ts`
  - Steps: 先写失败测试 → 实现。`source` 取 `getStartupResolution()`，未设置时用 `explicitAgent(process.argv, process.env)` 推出 `explicit` 或 `default`；`agents` 用 `listAgents(allProfiles 按 D6 排序, AGENT_PROFILE.name)`。不改 `current` 与 `profiles`
  - Verify: `npx vitest run test/api-agents.test.ts test/api-characterization.test.ts` 通过，`api-characterization.test.ts` 的断言一字未改；新测试覆盖默认、别名 `claude`、未知名 `foo` 三个场景
  - Depends on: 1.5
- [ ] 2.2 `setAgent` 方法
  - Files: `src/electron/api.ts`、`test/api-agents.test.ts`
  - Steps: 先写失败测试 → 实现。校验顺序：规范名、显式来源拒绝、等于当前不写、写入并返回 `restart: true`。测试中先 `setChoiceFile` 指向沙箱文件再按需 `setStartupResolution` 注入来源
  - Verify: `npx vitest run test/api-agents.test.ts` 通过，覆盖验收 5：成功写入后沙箱内除选择文件外所有文件内容哈希不变；非规范名、显式来源、选择当前项三种情形都不写文件；写失败返回错误
  - Depends on: 2.1
- [ ] 2.3 C2 检查点验证
  - Files: 无
  - Steps: 构建、全量测试、CLI 基线
  - Verify: `npm run build` 通过；`npm test` 无新增失败，跳过数不增加；`api-characterization` 与 `api-harness-characterization` 不改断言通过；CLI 基线 29 条无差异
  - No test needed: 本任务只汇总前面任务的验证
  - Depends on: 2.2

## 3. C3 桌面端启动顺序与重启

- [ ] 3.1 `main.ts` 启动时确定 Agent、动态加载 `api.js`
  - Files: `src/electron/main.ts`
  - Steps: 去掉对 `./api.js` 的静态 import；顶层依次设置选择文件路径、`resolveStartupAgent`、`setStartupResolution`、非显式时写 `SKILLS_AGENT` 与 `SKILLS_AGENT_BY_APP`、`await import('./api.js')`，之后注册 IPC 与 `whenReady`
  - Verify: `npm run build` 通过；`grep -n "from './api.js'" src/electron/main.ts` 无结果；沙箱探针见 3.3
  - Depends on: 2.3
- [ ] 3.2 `setAgent` 成功后重启
  - Files: `src/electron/main.ts`
  - Steps: IPC 返回后若 `method === 'setAgent'` 且 `data.restart`，置 `restarting`，约 100 毫秒后 `app.relaunch()` 与 `app.exit(0)`；`window-all-closed` 在 `restarting` 为真时不 `quit`
  - Verify: `npm run build` 通过；真正重启由 3.3 与 4.3 在沙箱中验证
  - No test needed: `main.ts` 依赖 Electron 运行时，vitest 无法加载，行为由沙箱探针与手工走查验证
  - Depends on: 3.1
- [ ] 3.3 沙箱探针脚本，自动检查启动取值
  - Files: `.viberigor/changes/desktop-agent-detection/evidence/probe-startup.mjs`
  - Steps: 参照 `extract-shared-service/evidence/launch-sandbox.mjs` 建沙箱（同时覆盖 `USERPROFILE`、`HOME`、`APPDATA`、`LOCALAPPDATA`），隐藏窗口启动，分情形检查 `getState.agent`：(a) 只有 `.claude` 目录；(b) 选择文件为 `codex`；(c) 同时预设 `SKILLS_AGENT_BY_APP` 与 `SKILLS_AGENT` 为同一个值，仍按选择文件取值；(d) `--agent` 显式指定优先。只杀自己启动的子进程
  - Verify: `node .viberigor/changes/desktop-agent-detection/evidence/probe-startup.mjs` 四种情形均输出符合预期，输出存入 `evidence/probe-startup.txt`
  - No test needed: 本任务产出的是验证工具本身
  - Depends on: 3.2
- [ ] 3.4 C3 检查点验证
  - Files: 无
  - Steps: 构建、全量测试、CLI 基线，运行探针
  - Verify: `npm run build` 通过；`npm test` 无新增失败；CLI 基线 29 条无差异；3.3 的探针全部符合预期
  - No test needed: 本任务只汇总前面任务的验证
  - Depends on: 3.3

## 4. C4 概览页界面

- [ ] 4.1 概览页 Agent 区块
  - Files: `public/ui.js`
  - Steps: “当前 Agent”卡片显示名字与来源标签（已检测到（未固定）、你选择的、由环境变量或参数指定、默认）；快捷设置下新增 Agent 下拉框与“切换并重启”按钮；显式来源时禁用并显示原因；点击后 `confirm()`（文案说明数据相互独立，未检测到时额外提示），确认后禁用全部按钮并提示重启；`getAgents` 失败或缺少 `agents` 时降级
  - Verify: `node --check public/ui.js` 通过；沙箱中的界面走查见 4.3
  - No test needed: 前端脚本无单元测试设施，行为由 4.3 在沙箱中验证
  - Depends on: 3.4
- [ ] 4.2 界面静态检查
  - Files: `public/ui.js`
  - Steps: 逐条对照 `spec.md` 中“概览页的 Agent 区块”的四个场景检查实现
  - Verify: 每个场景在 `ui.js` 中能找到对应分支（显式禁用、取消不调用、确认后禁用、失败降级），结果记入 `verification.md`
  - No test needed: 静态对照检查
  - Depends on: 4.1
- [ ] 4.3 沙箱走查（用户参与）
  - Files: `.viberigor/changes/desktop-agent-detection/verification.md`
  - Steps: `npm run build` 后用沙箱启动脚本启动；用户核对：Agent 列表与检测标注、选择并确认后重启、概览页显示新 Agent 及其独立数据、再次启动沿用、连续切换两次不被拒绝、`--agent` 启动时禁用；核对 `agent-choice.json` 落在沙箱的 `APPDATA` 之下
  - Verify: 走查结果与截图或说明写入 `verification.md`，覆盖验收 4
  - Depends on: 4.2

## 5. C5 回归与验证记录

- [ ] 5.1 全量回归
  - Files: `.viberigor/changes/desktop-agent-detection/verification.md`
  - Steps: 运行构建、全量测试、CLI 基线、`grep -rn I-001 src/` 确认重构遗留的 I-001 复现仍在；逐条对照提案的 6 条验收
  - Verify: `npm run build` 通过；`npm test` 无新增失败，跳过数不增加；CLI 基线 29 条无差异；验收 1 到 6 各有证据记入 `verification.md`
  - No test needed: 本任务只汇总前面任务的验证
  - Depends on: 4.3
- [ ] 5.2 同步重构任务的 5b 界面走查
  - Files: `.viberigor/changes/extract-shared-service/verification.md`、`.viberigor/changes/extract-shared-service/tasks.md`
  - Steps: 在 4.3 同一次沙箱走查里补做 `extract-shared-service` 的 5b 项（场景、MCP、Harness 等页面的核对），结果写入该任务的 `verification.md`，勾选其 `tasks.md` 的 5.2
  - Verify: `extract-shared-service/verification.md` 的 5b 有结果；其 `tasks.md` 的 5.2 已勾选
  - No test needed: 验证与文档记录
  - Depends on: 5.1

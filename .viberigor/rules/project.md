# skill-registry-cli 工程规则

## 编码准则

这四条准则针对 AI 编码时最常见的问题：没弄清就动手、做得比要求的多、顺手改了不相干的代码、没验证就说完成。它们偏向稳妥而不是速度，改一个错别字这类小事按常识处理即可。

### 1. 先弄清，再动手

- 把你的假设说出来。拿不准的地方直接问，不要自己选一个默默往下做。
- 需求有多种理解时，把几种理解都列出来，让用户选。
- 发现有更简单的做法，或者觉得要求本身有问题，说出来。
- 看不懂的地方先停下，指出具体哪里不明白。

### 2. 只做需要的

- 只实现被要求的功能，不加没人要的功能、配置项和扩展点。
- 只用一次的代码不抽象。
- 不为不可能发生的情况写错误处理。
- 写完回头看：如果能用明显更少的代码做到同样的事，就改短。判断标准是一位资深工程师会不会觉得它绕。

### 3. 改动要小而准

- 只碰完成任务必须改的地方。旁边的代码、注释和格式即使不合你的习惯也不动。
- 沿用文件里现有的写法。
- 没坏的东西不重构。看到无关的死代码，告诉用户，不要顺手删。
- 自己的改动造成的多余导入、变量和函数要清理干净；改动之前就存在的不清理，除非用户要求。
- 检查方法：每一行改动都能说出它对应需求里的哪一点。

### 4. 用可验证的目标驱动

- 动手前把任务换成能验证的目标：“加校验”换成“先写非法输入的测试，再让它们通过”；“修 Bug”换成“先写能复现的测试，再让它通过”；“重构”换成“改动前后测试都通过”。
- 多步任务先列出每一步和它的验证方式，再逐步执行。
- 验证通过了才算完成。目标写得含糊（“让它能用”）时，先把它问清楚。

这些准则起作用的表现是：改动里不相干的内容变少，因为做复杂了而返工的次数变少，问题在动手前被问出来而不是出错后才暴露。

---

## skill-registry-cli 全局约束

- 语言与模块：TypeScript 严格模式（`tsconfig.json` 的 `strict`），ESM（`package.json` 的 `"type": "module"`）。源码内相对导入写 `.js` 后缀，`src/` 下现有的导入均如此。
- 产物：`dist/` 由 `npm run build` 生成，已在 `.gitignore` 中，不入库。`bin` 与 `main` 指向 `dist/`。
- 发布内容：`package.json` 的 `files` 只含 `dist` 与 `README.md`。
- 依赖：运行时依赖只有 `smol-toml` 与 `fflate`（`package.json`；`fflate` 用于解压 ZIP，锁定次版本 `~0.8.4`）。
- 视图安全（`README.md` 第 9 节）：非 dry-run 的 `sync` 前必须备份对应视图；删除视图 symlink 不得删除 registry 内容；只把含 `SKILL.md` 的目录当作受管技能，非技能文件不 prune；lock 用临时文件写入后 rename。

## 架构约束

依据 `.viberigor/artifacts/project/architecture/architecture.md`，详细的模块与接口见该文件。

- **对外契约不随意改**：命令名、参数、输出文本、退出码，桌面端的 IPC 方法名与 `{ ok, data }` 结构，以及 `config.toml`、`.skills.lock`、`harness.lock`、`agents.toml`、`SKILL.md` 的字段名，都已被用户或其他 Agent 读取。改动前先在 architecture.md 的接口契约里核对。
- **视图写入先备份**：非 dry-run 的视图重建前必须调用 `backupView`；`sync` 默认不 prune，只有 `--prune` 才删除受管技能条目。
- **投影只动自己管理的条目**：只移除 `harness.lock` 里该目标文件记录的受管条目，保留手写条目；投影按目标文件记录（`harness.lock` schema 2，ADR-0011、ADR-0012）。读取损坏的 lock 时必须报错，不能当作“没有记录”。
- **注册表写入走事务**：写入注册表的版本目录先放在点开头的暂存目录里，校验后改名换入，失败时回滚，不退回“复制加删除”。来源索引 `.skills-sources.toml` 只在写锁 `.skills-sources.lock` 内写入；读到损坏的索引必须报 `REGISTRY_INDEX_CORRUPT`，不能当作“没有记录”（ADR-0009）。
- **Agent 差异只在适配描述里维护**：检测依据、路径、链接方式、MCP 与模型投影写在 `src/adapters/` 的适配描述里（ADR-0007），`harness.ts`、`materialize.ts` 与 `service/` 不写死任何 Agent 的路径。新增取值必须带证据等级，`secondary` 与 `unverified` 的取值不得驱动默认行为（测试校验）。
- **入口只经 SDK 调用业务**：命令行（`src/cli/`）与桌面端（`src/electron/`）只经 SDK client 调用业务，不在入口里拼装流程（ADR-0006）。进程全局（`process.cwd()`、`homedir()`、`process.env`、`process.argv`）只在入口文件读取，其他文件只能作为可选参数的缺省值读取，由 `test/static-guards.test.ts` 强制。
- **靠文件恢复的多步写入**：恢复所依赖的文件（日志、备份、`.pending`）必须先写临时文件（`.tmp` 或 `.part`）再改名，文件存在即完整；恢复失败时保留备份与日志，不能先删。评审这类改动时问“被杀在任意两步之间会怎样”，并写崩溃与并发用例（依据：scene-model 审查）。
- **锁外读、锁内写**：流程在锁外采集输入、锁内写入时，锁内必须重新核对输入，变化就重新计划。
- **改写用户拥有的配置文件**：替换或删除一块区域前，先确认其中没有本工具不生成的内容；有就拒绝并说明，不静默丢弃（Codex 区段编辑器即如此）。
- **入口的 Agent 参数走白名单**：桌面端与命令行接收的 `agent`、路径类参数，只接受已知 Agent 名与绝对路径；未知名字不能经适配器回退去拼路径（桌面端 `assertKnownAgent`，desktop-ui-v2 审查）。
- **界面的错误与一次性提示由调用方清除**：渲染本身不清除刚显示的错误；清除时机只在新调用开始、切页、切范围、重试时发生，避免刷新路径里隐式清掉失败原因。
- **已知的现状，改动时注意**：CLI 业务错误只写标准错误，退出码仍为 0。这是现状，修复要走单独的任务。

## 工程流程与恢复入口

已接入工程流程：正文 `.viberigor/workflow/engineering.md`，项目版 Engine `.viberigor/workflow/engine.md`，执行记录 `.viberigor/state/workflow-state.md`。开始工作前先读执行记录，核对未完成步骤的实际状态，再从那里继续。

## 规则维护

- 沉淀新规则时，AI 提出内容、适用范围、三层落位与验证方式，经人审核确认后写入。
- 反复违反的 L3 规则评估提升到 L2 或 L1，L2 中能机械判定的评估提升到 L1。提升、迁移及原条目调整均提交审核。
- 一条规范只保留一份权威正文。其他位置以索引或链接引用。
- L2、L3 规则尽量配上验证方式，完成任务时报告实际执行的命令与结果。
- 每季度回顾规则，关注无人违反、已失效、重复或已被工具覆盖的条目。AI 提出保留、修订、提升或删除建议及依据，所有变动均经人审核确认后执行。

## 目录索引

当前没有目录规则：`.viberigor/rules/scopes/` 未建，也还没有只与某个目录相关、且有依据的约定。新增目录规则时在这里登记适用路径、规则文件和加载方式。

- 分析、设计、修改或审查代码前，按计划涉及的文件路径匹配目录索引，读取全部命中的规则。
- 父子目录同时命中时都读。新增文件按计划落点匹配，移动文件按源和目标两个路径匹配。
- 任务范围扩大时先补读，再继续。

## 专题索引

| 任务条件 | 专题文件 | 对应的 Skill | 读取时机 |
|---|---|---|---|
| 提交、分支、PR、合并、版本与发布 | 无（按 Skill 执行） | `vr-git-workflow-and-versioning` | 提交、开 PR、合并或发布之前 |
| 代码任务的设计阶段 | 无（按 Skill 执行） | `vr-code-simplification` | 设计阶段 |
| 界面、组件、交互、状态或布局（`public/` 下的界面） | 无（按 Skill 执行） | `vr-frontend-ui-engineering` | 界面相关修改之前 |
| CLI 命令、registry 与 harness 的对外接口和跨模块数据格式 | 无（按 Skill 执行） | `vr-api-and-interface-design` | 接口与契约的设计与修改之前 |

## 验证

| 改了 | 跑 | 检查状态（已接入必经入口／只能手工运行／待接入） |
|---|---|---|
| `src/` 下的任何 TypeScript | `npm run build`（tsc 严格模式类型检查） | 只能手工运行 |
| 行为变化或新增逻辑 | `npm test`（vitest，测试在 `test/`） | 只能手工运行 |
| `src/electron/` 或 `public/` | `npm run app:dev` 启动桌面端后，手工走一遍相关路径 | 只能手工运行 |
| `src/cli/`、`src/sdk/`、`src/service/`、`src/electron/` 的行为（任何改动） | `bash .viberigor/artifacts/project/context/baseline-cli/capture-v2.sh <输出目录>` 与 `capture-agents-v2.sh <输出目录>`（输出目录必须是绝对路径），分别与 `baseline-cli/out-v2/`、`baseline-cli/out-agents-v2/` 用 `diff -r` 比对（旧的 `capture.sh`、`out/` 已退役）；`npm test` 中的 `api-characterization.test.ts` 与 `static-guards.test.ts` | 只能手工运行 |
| `public/` 的版式、样式或模板 | 沙箱走查：用 `.viberigor/changes/archive/2026-12-09-desktop-ui-redesign/evidence/` 的 `walkthrough-ui.mjs` 在改动前后各跑一遍，用 `compare-walkthrough.mjs` 逐步比对；浅色与深色、880×600 下的截图与溢出检查；`check-ui.mjs` 量取对比度 | 只能手工运行 |
| `src/registry/`、`src/backups/`、`src/service/lifecycle.ts`、`src/service/backups.ts` | `npm run build` 之后运行 `node .viberigor/changes/archive/2026-12-12-registry-foundation/evidence/walkthrough.mjs`（沙箱走查，同时监视真实 Agent 目录不变），退出码为 0 | 只能手工运行 |

- 界面改动要有可重复的沙箱走查脚本作基准，不凭眼看。脚本在临时用户目录里启动 Electron，同时覆盖 `USERPROFILE`、`HOME`、`APPDATA`、`LOCALAPPDATA`，不触碰真实目录。
- 模板里不写内联 `style="…"`：应用的 CSP 是 `style-src 'self'`，会拦截它，样式一律用 class。
- 新配色用 WCAG 公式量取对比度，正文与按钮文字不低于 4.5:1，不靠目测。
- 两个任务共用同一个文件（如 `public/ui.js`）时，先让对方提交，或在基准里记下该文件的 `git hash-object`，对方提交后核对哈希未变。
- 基线脚本的 `HOME_DIR` 写死在脚本里（本机的临时目录）。换机器运行前要改成本机的临时目录，否则输出路径不一致。
- 比对前先把备份时间戳归一化，脚本已经在采集时做了；比对的是 `out/` 里的归一化结果。
- 在 Windows 上测“文件被占用”，用 PowerShell 的 `[System.IO.File]::Open(path,'Open','Read','Read')` 持有文件（只共享读）；Node 打开的文件不阻止删除与改名，测不到占用。先确认测试在修复前会失败。
- 基线的运行环境没有 symlink 权限，视图全部为复制模式（见 baseline.md 的“环境差异”）。在有权限的环境里比对前，要先重新采集基线。

- Windows 沙箱测试同时覆盖 `USERPROFILE`、`HOME`、`APPDATA`、`LOCALAPPDATA`，并清空 `CODEX_HOME`、`CLAUDE_CONFIG_DIR`、`CODEBUDDY_CONFIG_DIR`。
- 测多 Agent 行为的用例：先断言夹具里实际检测到的 Agent 数量不少于预期，再断言结果；不要设置 `SKILLS_AGENT`，它会把结果限定为单个 Agent，使多 Agent 断言变成空检查（desktop-ui-v2 阶段 5 发现）。
- 全量 `npm test` 并发时偶发 30 秒超时（子进程与跨进程锁用例）：先单独重跑再判断是不是回归，并在回归验证里注明。

- 说「做完」前报实际跑过的命令和结果；没跑或跑不了要说明原因。

## 安全与授权

- 用户本机的真实配置（如 `~/.config/skills/config.toml`、各 Agent 的 MCP 定义）不入库；README 中的配置都是示例。
- 发布前用 `npm pack --dry-run` 核对打包内容只含 `dist/`、`README.md` 与 `package.json`。

推送、开 PR、合并、部署、改线上数据：每次都要发起人在当前会话里明确同意。

## 审查

对照需求查正确性，跳过风格；按影响排序；不要为了过审查加抽象。

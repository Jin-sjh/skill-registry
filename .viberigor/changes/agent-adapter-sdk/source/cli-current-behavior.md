# CLI 现状行为清单（供你对照“自己的设计”标注哪里不对）

依据：`src/index.ts`、`src/service/*`、`src/config.ts`、README、domain-model.md。只描述现在是什么，不评价。每条后面留一个“你的设计？”由你填：对 / 不对（应为…）/ 不关心。

## A. 概念模型（现状）

| # | 现状 | 你的设计？ |
|---|---|---|
| A1 | **注册表（registry）** 是真源，按 `name/version` 存正文，默认全 Agent 共享 `~/.skills-registry` | |
| A2 | **视图（view）** 是各 Agent 读取技能的目录，由注册表物化（symlink/复制）；全局视图在用户目录，项目视图在项目根下 | |
| A3 | **场景（scene）** = 一组“全局订阅”的名字，`active_scene` 决定全局视图暴露什么；项目没有独立的 active_scene，跟全局同名场景 | |
| A4 | **订阅为空 = lenient 下全量**。场景一新建就是空订阅，所以“新场景”里什么都不订阅反而等于全部可见 | |
| A5 | **模式 lenient/strict**：缺失技能/依赖是警告还是报错；strict 只物化订阅 + 依赖闭包 | |
| A6 | **harness** = 一个场景 + 一组 MCP 名 + 一个模型；`active_harness` 记录最近一次 `harness use` 的结果 | |
| A7 | **MCP 定义库**与 harness 的“启用名单”分离 | |
| A8 | **Agent**：`--agent` 或环境变量，**默认硬编码 workbuddy**；每个 Agent 有独立的配置目录（config.toml、lock）和视图；注册表默认共享 | |
| A9 | 项目根 = 当前目录向上找 `.skills.toml` 或 `.git` | |

## B. 命令的实际行为

| # | 命令 | 现状行为 | 你的设计？ |
|---|---|---|---|
| B1 | `init` | 预览（默认）/ `--apply`：把 `~/.<agent>/skills` 里含 SKILL.md 的目录**复制**进注册表；首次创建 config（general/lenient/symlink/共享）。`--project` 额外创建项目 `.skills.toml`，并把项目技能登记进当前场景的项目订阅。原视图不动 | |
| B2 | `use <scene>` | 场景不存在则**隐式新建（空订阅）**；写 active_scene；sync（**不 prune**，视图只增不减，README 称已知缺口）。**不改 active_harness**，所以 active_harness 可能和 active_scene 对不上 | |
| B3 | `sync` | 按当前配置重建全局+项目视图；`--prune` 才删多余受管条目；`--dry-run` 零副作用；`--restore <path>` 从备份恢复；每次真写前备份视图 | |
| B4 | `add <name>` | 订阅名不做任何校验（不检查注册表是否有、版本是否存在、场景是否存在——场景不存在则建）；写配置后 sync（不 prune）。缺失技能只在 sync 输出“跳过缺失技能” | |
| B5 | `remove <name>` | 只改订阅，不删正文，不删视图 symlink（需 `sync --prune`）；订阅里没有这个名字也不报错 | |
| B6 | `list` | 只显示**解析结果**：全局 / 项目 / 有效三组 + warning。**没有任何命令能列出“注册表里有哪些技能”以及“哪些没订阅”** | |
| B7 | `why <name>` | 只在**当前场景的解析结果**里找，找不到就说“当前场景未解析出”，不查注册表或视图 | |
| B8 | `doctor` | 只做一件事：静态扫描技能正文里出现但没声明在 `depends_on` 的其他技能名 | |
| B9 | `store prune [--dry-run]` | **名字叫 prune 但从不删除**：只列出未被任何场景引用的版本；dry-run 与否只是措辞不同 | |
| B10 | `harness add/set/set-model/add-mcp/remove-mcp/remove` | 直接改配置。`add` 不校验场景是否存在；`add-mcp` 引用未注册的 MCP **只警告仍加入** | |
| B11 | `harness use <n> [--dry-run]` | 顺序：写 active_harness+切场景（场景缺失只警告，仍记 active_harness）→ 同步视图（不 prune）→ 投影 MCP（项目根有配置写项目级，否则用户级；Agent 无投影路径则跳过）→ 投影模型（按 Agent：写文件或只提示）。全程备份，restore 回滚 | |
| B12 | `harness restore <n>` | 按 harness.lock 里的备份写回；没有备份时给出几种文案；输出带数组下标（I-001）；旧备份路径可能过时（I-003） | |
| B13 | `mcp add/list/remove` | 先查重名再校验：stdio 必须有 command，remote 必须有 url；env 用 `K=V,K2=V2` 逗号分隔；删除被 harness 引用的定义**不检查** | |
| B14 | 没有的命令 | 无场景管理（`scene list/add/remove/rename`）；无 mode/link/share_registry 的设置命令（只能手改 config.toml）；无 Agent 列表/当前 Agent/已安装检测命令；无 `--json` 输出；无 Agent 之间的数据对照 | |

## C. CLI 与桌面端目前的差异（来自代码与走查）

| # | 差异 | 你的设计？ |
|---|---|---|
| C1 | 桌面端启动时检测已安装 Agent 并可切换；CLI 默认 workbuddy，不检测 | |
| C2 | 桌面端有设置 mode/link/共享注册表、新建/删除场景（API 有、界面没入口）、技能列表（注册表+是否订阅）；CLI 没有对应命令 | |
| C3 | `harness add-mcp` 未注册的 MCP：CLI 警告后仍加，桌面端拒绝 | |
| C4 | `mcp add` 重名：CLI 报错，桌面端返回 ok+error，界面提示“已添加” | |
| C5 | `mcp add` 的 env 格式：CLI 逗号分隔，桌面端按行 | |
| C6 | 桌面端 API 的 harness 增删改直接读写 config，没走服务层（CLI 也是），所以“业务规则”在两个入口各写一份 | |
| C7 | 桌面端没有任何输入校验（空名称等），因为校验原本就不在服务层 | |
| C8 | 桌面端的 `why` 文案是“未找到安装记录”，CLI 是“当前场景未解析出” | |
| C9 | 桌面端 doctor 页的渲染和后端返回结构不匹配（页面为空） | |

## D. 做成 SDK（进程内库）的技术现状

- `agent.ts` 在**模块加载时**读 `--agent` / `SKILLS_AGENT` 并生成路径常量（`config.ts` 里的 `CONFIG_PATH`、`VIEW_DIR` 等）。结果：一个进程只能有一个 Agent，无法 `createClient({agent, projectRoot})`；桌面端为此在切换 Agent 时**重启整个应用**。
- `findProjectRoot()` 依赖 `process.cwd()`，服务层需显式传项目根（`syncScene` 已改，其他函数未统一）。
- 服务层（`src/service/`）目前只覆盖：sync、subscriptions、harness use/restore、mcp add/remove、context、agents。**尚未覆盖**：init、list/why/doctor/store prune、harness 的 add/set/…、mcp list、mode/link/share 设置、场景管理。
- 服务层不输出文字（好），但返回的 `SyncResult` 里仍夹带少量拼好的中文；SDK 应只返回结构化数据，文案由 CLI/桌面端渲染。
- 没有 `package.json` 的 `exports`/类型入口，库形态要新增。

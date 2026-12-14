# 范围外问题

提交方式：未设置
提交位置：未设置

## I-001 恢复视图与配置时，CLI 多打印出数组下标和原始数组

- 状态：已修复（registry-foundation 任务 7.4，随 PR #3 合并，合并提交 `854136b`），无需再提交到问题跟踪
- 严重程度：低
- 发现于：2026-12-08，前置阶段 3（测试基线），阶段 3；提交 516dc6b
- 位置：`src/index.ts:93`、`src/index.ts:196`、`src/index.ts:198`、`src/index.ts:611`、`src/index.ts:615`（均为 `.forEach(log)`）
- 现象：`harness restore dev` 的输出为 `0 [ '已恢复 … ' ]`，行首多出数组下标 `0`，后面跟着整个数组。原因是 `forEach` 把 (元素, 下标, 数组) 三个参数都传给了 `log`。恢复本身成功。
- 预期：每条动作单独一行，只输出文本，与 `sync` 的其他输出一致。
- 复现：在基线夹具中执行 `harness restore dev`（基线采集脚本第 17 条，`.viberigor/artifacts/project/context/baseline-cli/out/17-harness-restore.txt`）。
- 影响：所有用 `forEach(log)` 输出动作的路径都会出现，包括 `sync --restore`、`init --apply` 与 harness 恢复。不影响数据，只影响输出可读性。
- 范围外的原因：抽取共享服务层的任务要求输出逐字节不变，这一修复会改变输出，应单独做。
- 补充：无。

## I-002 写入 config.toml 与 .skills.toml 时字符串没有转义

- 状态：已修复（scene-model，PR #4 合并提交 `58bd15c`，见验收条件 9 的 `scenes-toml` 用例；2026-12-14 用户决定不再提交到问题跟踪）
- 严重程度：低
- 发现于：2026-12-08，前置阶段 3（测试基线），阶段 3；提交 516dc6b
- 位置：`src/config.ts`（`saveConfig` 对 `active_scene`、`mode`、`link`、`active_harness`、场景名、harness 的 `scene` 直接拼接；`saveProjectConfig` 对 `name` 与项目订阅直接拼接）
- 现象：这些值含反斜杠或双引号时，写出的 TOML 无效，之后 `loadConfig` 会失败。`lock.ts` 的 `q()` 已做完整转义，`config.ts` 的 MCP 字段使用了 `tomlStr`，两处都没有覆盖这些字段。
- 预期：所有字符串字段统一转义，与 `lock.ts` 一致。
- 复现：未核实。推断：`skills add x --scene 'a\b'` 之类的名字会写出无效文件，需要在测试中确认。
- 影响：名字里含特殊字符的用户，配置文件会损坏，所有命令都会失败，直到手工修复。触发条件少见。
- 范围外的原因：与当前前置阶段的任务无关，修复需要单独的任务和测试。
- 补充：无。

## I-003 harness 锁合并时，旧的备份路径被保留，可能恢复到过时的内容

- 状态：已修复（registry-foundation 任务 2.7，提交 `0f98431`，方案 A，随 PR #3 合并，合并提交 `854136b`），无需再提交到问题跟踪
- 严重程度：中
- 发现于：2026-12-08，任务“抽取共享服务层”的阶段 4 任务 0.2（补充 CLI 基线），提交 4c45224
- 位置：`src/harness.ts:99-112`（`mergeLock` 中 `mcpFile`、`mcpBackup`、`modelFile`、`modelBackup` 使用 `prev?.x ?? patch.x`，优先保留旧值）
- 现象：第一次投影时目标文件存在，产生备份并写入 `harness.lock`。之后删除目标文件，再次投影（这次没有备份），锁里仍然是第一次的备份路径。随后执行 `harness restore`，会用过时的备份覆盖当前文件。基线第 24 条 `harness-restore-no-backup` 复现了这一点：恢复输出的是旧备份，而不是“没有可恢复的备份”。
- 预期：每次投影后，锁里的备份路径应反映最近一次投影的结果；本次没有备份时，锁里的备份路径应为空。
- 复现：见 `.viberigor/artifacts/project/context/baseline-cli/out/23-harness-use-no-backup.txt` 与 `24-harness-restore-no-backup.txt`（采集脚本的命令顺序：先删除 `.mcp.json` 与 `models.json`，再 `harness use dev`，再 `harness restore dev`）。
- 影响：删除过目标文件后再投影并恢复，会用旧内容覆盖用户的当前配置。触发条件是“目标文件被删除且投影记录未清理”，不常见，但后果是覆盖配置。
- 范围外的原因：修复会改变 `harness restore` 的输出与行为，属于 harness 投影的修复，不属于“行为不变”的重构。
- 补充：2026-12-11 纳入 registry-foundation。用户选择的修复语义（design.md D9 方案 A）：同一 harness 连续投影时保留最早的备份，目标文件不存在（没有备份）时清空备份路径，切换到另一个 harness 时重新开始；`harness`、`model` 等字段一律取本次投影的值。与上面“预期”的差别是保留最早的备份，以便恢复到投影前的原始配置。

## I-004 桌面端 preload 以 ESM 编译，沙箱中加载失败，界面的 IPC 调用全部不可用

- 状态：已修复（修复与抽取共享服务层分开提交；2026-12-14 用户决定不再提交到问题跟踪）
- 严重程度：高（桌面端功能全部不可用，但 CLI 与 IPC 层不受影响）
- 发现于：2026-12-08，任务“抽取共享服务层”的阶段 4 检查点 C5，桌面端走查（任务 5.2）
- 位置：`src/electron/preload.ts`（编译产物 `dist/electron/preload.js` 含 `import` 语句）；`src/electron/main.ts` 的 `webPreferences.preload` 指向 `preload.js`；`package.json` 中 `"type": "module"`
- 现象：窗口能打开，导航可以切换，但除“初始化”页（不调用 IPC）外，其余页面渲染失败，面板停留在上一个页面的内容。`public/ui.js` 中 `window.api` 未定义，`call()` 抛出 TypeError，`render()` 因此没有更新面板。
- 推断原因：Electron 33 默认开启沙箱（sandbox），沙箱中的 preload 必须是 CommonJS，不能是 ESM。编译后的 preload 使用 `import`，加载失败，`contextBridge.exposeInMainWorld(api, ...)` 没有执行。
- 预期：preload 以 CJS 形式加载（例如编译为 `preload.cjs`，或为 preload 单独输出 CommonJS），`window.api.call` 可用。
- 复现：`npm run app:dev` 启动后，点击“技能”，面板仍显示“初始化 / 吸入注册表”。读取 `dispatch` 的 IPC 层（`listSkills`、`getState` 等）在真实用户目录中均返回 ok，因此问题在渲染进程与 preload，不在服务层。
- 影响：桌面端所有需要 IPC 的功能不可用，包括概览、技能、Harness、MCP、诊断。CLI 不受影响。
- 范围外的原因：与抽取共享服务层无关，修复涉及构建配置与 main 的 preload 路径，需要单独的任务和测试。
- 补充：已用探针确认原因：对同样的 ESM 写法加载时，控制台报 Cannot use import statement outside a module，window.api 为 undefined；对 CJS 的 preload.cjs，window.api 可用，getState、listSkills 返回 ok。修复：preload.ts 改名为 preload.cts，单独的 tsconfig.preload.json 以 CommonJS 输出为 dist/electron/preload.cjs，main.ts 指向 preload.cjs，package.json 的 build 增加第二步。

## I-005 桌面端不识别已安装的 Agent，也不能切换，只能靠启动时的环境变量

- 状态：已修复（任务 desktop-agent-detection，提交 d1126d1 至 b31c4ff），无需再提交到问题跟踪
- 严重程度：中（桌面端对非默认 Agent 的用户基本不可用，CLI 可用 --agent 或 SKILLS_AGENT）
- 发现于：2026-12-09，任务“抽取共享服务层”的阶段 4 检查点 C5，桌面端走查（任务 5.2）
- 位置：`src/agent.ts`（Agent 只取自 `--agent`、`SKILLS_AGENT`，否则固定为 `workbuddy`）；`public/ui.js:32`（概览请求了 `getAgents` 但没有使用返回的 profiles）；`src/electron/api.ts` 的 `getAgents`（只返回 profile 名称列表，没有“是否已安装”的信息）
- 现象：不设置环境变量启动桌面端时，“当前 Agent”固定显示 workbuddy，即使机器上装的是 Claude Code（存在 ~/.claude/skills）。界面没有 Agent 列表，也不能切换；其他 Agent（codebuddy、claude-code、codex、gemini、copilot、trae）都没有被识别。
- 预期：桌面端能列出已知 Agent 及其是否已安装（例如检查各 profile 的 viewDir 的父目录是否存在），并允许选择；或至少把“当前 Agent 由环境变量决定”显示在界面上。
- 复现：在没有 SKILLS_AGENT 的环境运行 `npm run app:dev`，看概览页。
- 影响：用户看到的数据与实际使用的 Agent 不符，容易误以为数据缺失；在错误的 Agent 下操作还会写到该 Agent 的目录。
- 范围外的原因：与抽取共享服务层无关，且 Agent 切换涉及模块加载时的路径常量（见 `agent.ts` 注释），修复需要单独设计。与 RFC-multi-agent 的未完成部分相关。
- 补充：重构前后行为一致，已用真实用户目录下的只读调用比对。

## I-006 桌面端界面观感粗糙

- 状态：已修复（任务 desktop-ui-redesign，提交 5675e12 至 ece18ad），无需再提交到问题跟踪
- 严重程度：低（不影响功能）
- 发现于：2026-12-09，任务“桌面端 Agent 识别”的沙箱走查（任务 4.3），用户反馈“UI 感觉有点丑”
- 位置：`public/ui.html`、`public/ui.js` 及其样式
- 现象：页面是简单的深色表格加表单，间距、层级、控件风格都比较朴素；用户的原话是“有点丑”，没有指出具体哪一处。
- 预期：待用户说明想要的方向（整体重做，还是只改信息密度、配色、控件样式）后再定。
- 范围外的原因：与 Agent 识别无关，是独立的界面改版任务，需要先定设计方向。

## I-007 概览页“激活 Harness”卡片的值没有转义

- 状态：已修复（随任务 desktop-ui-redesign，提交 efe625d，概览页改为 `esc(d.activeHarness)`），无需再提交到问题跟踪
- 严重程度：低（值来自本机配置，不是外部输入）
- 发现于：2026-12-09，任务“桌面端 Agent 识别”阶段 5 的独立代码审查
- 位置：`public/ui.js` 概览页模板里的 `${d.activeHarness || '（无）'}`，其余字段都经过 `esc()`
- 现象：harness 名字直接拼进 HTML；名字含 `<`、`&` 等字符时会被当作标签或实体解析。
- 预期：与其他字段一样经 `esc()` 转义。
- 范围外的原因：不属于 Agent 识别；界面重做任务（I-006）会重写这个页面，可以一并处理。

## I-008 命令行 `why` 的“来源配置”总是显示 (未知)

- 状态：已修复（registry-foundation 任务 5.3，提交 `aa0d0c4`，随 PR #3 合并，合并提交 `854136b`），无需再提交到问题跟踪
- 严重程度：低
- 发现于：2026-12-10，agent-adapter-sdk 的 C3（服务层改接上下文）
- 位置：`src/cli/render/registry.ts` 的 `renderWhy` 固定输出 `(未知)`（agent-adapter-sdk 起）；SDK 的 `scene.why` 与 `--json` 已带真实来源。改造前是 `src/index.ts` 的 `cmdWhy` 调用 `resolveContext` 时没有传来源配置
- 现象：`skills why <name>` 的“来源配置”一行总是 `(未知)`；桌面端的 why 传了来源配置，能显示 `config.toml` 或 `.skills.toml` 的路径。
- 预期：命令行与桌面端一样显示来源配置路径。
- 复现：基线采集脚本第 8 条，`.viberigor/artifacts/project/context/baseline-cli/out/08-why-alpha.txt`。
- 影响：只影响输出的信息量，不影响数据。
- 范围外的原因：agent-adapter-sdk 要求命令行输出逐字节不变；修复会改变基线，服务层已用 `withSource` 参数保留了这一差异，修复时只需在命令行入口改为默认值。
- 补充：无。

## I-009 `getSkill` 按字符串比较版本，`1.10.0` 被排在 `1.9.0` 之前

- 状态：已修复（scene-model，PR #4 合并提交 `58bd15c`，见验收条件 9 的 `resolver` 用例；2026-12-14 用户决定不再提交到问题跟踪）
- 严重程度：中
- 发现于：2026-12-11，registry-foundation 的阶段 2（方案）
- 位置：`src/registry.ts` 的 `getSkill`，`sat.sort((a, b) => (a.version < b.version ? 1 : -1))`
- 现象：同一技能有 `1.9.0` 与 `1.10.0` 两个版本、订阅范围为 `*` 时，解析选中 `1.9.0`。
- 预期：按语义化版本比较，选中 `1.10.0`。
- 复现：注册表放入 `demo/1.9.0` 与 `demo/1.10.0`，订阅 `demo`，运行 `skills list`。
- 影响：`update` 新增的版本可能不被选为最高版本；不损坏数据。
- 范围外的原因：registry-foundation 不改解析规则；修复会改变已有订阅的解析结果，应随场景模型的解析重写一并处理。
- 补充：无。

## I-010 依赖 `smol-toml` 有一个中等级别的安全公告（解析时间为二次方）

- 状态：待提交（2026-12-12 用户决定暂缓；2026-12-14 scene-model 阶段 6 再次暂缓，下一个任务的阶段 6 再问）
- 严重程度：低
- 发现于：2026-12-11，registry-foundation 阶段 5（`npm audit --omit=dev`）；提交 1e9fa22
- 位置：`package.json` 的 `"smol-toml": "^1.3.0"`，当前安装版本不高于 1.8.0
- 现象：`npm audit` 报 GHSA-r4xh-jqrq-34v2：`parse()` 每读一行键都重新扫描到文档末尾，构造的大文件会让解析耗时按二次方增长。
- 预期：升级到公告给出的修复版本，`npm audit --omit=dev` 无告警。
- 复现：`npm audit --omit=dev`。
- 影响：本工具解析的 TOML 都是本机文件（配置、锁、来源索引、备份元数据），不解析下载的内容；需要有人在本机放一个特制的大文件才会变慢，不影响数据。
- 范围外的原因：该依赖在 registry-foundation 之前就存在，升级依赖不属于本变更的任务。
- 补充：无。

## I-011 注册表根目录里有悬空链接时，读取注册表的命令都以 INTERNAL 失败

- 状态：待提交（2026-12-12 用户决定暂缓；2026-12-14 scene-model 阶段 6 再次暂缓，下一个任务的阶段 6 再问）
- 严重程度：中
- 发现于：2026-12-11，registry-foundation 阶段 5（代码审查）；提交 18116be
- 位置：`src/registry.ts` 的 `listSkills`（`statSync(nameDir)`，改动前的 81b3a6f 里已经如此）；`src/service/health.ts` 的 `versionMismatches` 照搬了同样的写法
- 现象：在注册表根目录放一个目标不存在的 junction（例如 `ghost`），`doctor`、`list`、`update` 的 `--json` 都输出 `ok:false`、`INTERNAL`、`ENOENT: no such file or directory, stat ...`，退出码 1。
- 预期：读不了的条目跳过；`doctor` 把它作为一项警告报告，其余检查照常。
- 复现：见上；探针脚本在阶段 5 用构建产物在临时目录运行。
- 影响：用户手工往注册表里链入技能、之后删掉链接目标时，几乎所有命令都失败，`doctor` 也无法给出诊断。不影响数据。
- 范围外的原因：根源是改动前就存在的 `listSkills`，影响所有命令；修改它会改变改动前的行为，应单独处理并一起修 `versionMismatches`。
- 补充：无。


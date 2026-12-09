# Design

## Context

- Agent 在模块加载时就固定了：`src/agent.ts` 读取 `--agent` 或 `SKILLS_AGENT`，否则取 `workbuddy`，导出 `AGENT_NAME` 与 `AGENT_PROFILE`；`config.ts` 的路径常量、`api.ts` 等都依赖它。因此 Agent 必须在 `agent.ts` 第一次被加载之前确定，运行时不能热切换。
- 桌面端入口 `src/electron/main.ts` 现在用静态 `import { dispatch } from './api.js'`。ESM 会先求值全部静态依赖，`agent.ts` 因此在 `main.ts` 的函数体执行之前就已定稿。要在启动时检测并选择 Agent，必须把 `api.js` 改成在确定 Agent 之后再动态加载。
- 各 Agent 的数据相互独立：`configDir`（workbuddy 为 `~/.config/skills`，其余为 `~/.config/skills-<name>`）、注册表、视图目录各自分开。所以“记住的选择”不能存进任何一个 Agent 的 `configDir`，否则选择会随当前 Agent 变化而分裂。
- `getAgents` 现在返回 `{ current, profiles }`，由 `api-characterization` 测试固定（断言 `current` 为 `workbuddy`、`profiles` 含内置名）。`api.ts` 不 import `electron`，因此 vitest 可以直接测它。
- `profiles.ts` 的 `allProfiles()` 把用户自定义（`agents.toml`）排在内置之前；`BUILTIN` 未导出。
- 沙箱走查已经发现：只改 `USERPROFILE` 会让 Electron 启动即崩溃，需要同时改 `APPDATA`、`LOCALAPPDATA`（`evidence/launch-sandbox.mjs`）。Electron 的 `userData` 位于 `APPDATA` 之下，所以沙箱可以隔离它。

## Goals / Non-Goals

**Goals:**

- 桌面端启动时能给出确定的 Agent，并说明它的来源（显式指定、记住的选择、检测到、默认）。
- 界面列出全部已知 Agent 及其是否已安装，并能选择另一个 Agent，确认后重启生效。
- 检测与选择不写任何 Agent 的视图、配置或锁。

**Non-Goals:**

- 不改 CLI，不改 `src/agent.ts`，不改各 profile 的内容。
- 不做运行时热切换，不迁移或合并不同 Agent 的数据。
- 不判断 Agent 程序能否运行，不检查版本、不查 `PATH`。
- 不做多 Agent 同时管理的视图。

## Impact Analysis

- **Direct changes**: 新增 `src/service/agents.ts`；`src/profiles.ts` 新增一个导出函数 `builtinAgentNames()`（只读，不改任何 profile）；`src/electron/main.ts`（启动时确定 Agent、动态加载 `api.js`、选择后重启）；`src/electron/api.ts`（`getAgents` 新增字段，新增 `setAgent`）；`public/ui.js`（概览页的 Agent 区块）；新增测试。
- **Upstream / downstream and interfaces**: `getAgents` 只新增字段，保留 `current` 与 `profiles`。新增 IPC 方法 `setAgent`。其他方法不变。`preload` 不变。CLI 不 import 新模块。
- **Existing data and state**: 新增一个文件 `<userData>/agent-choice.json`，只在用户于界面中选择 Agent 时写入。不读写任何 Agent 的配置、注册表、视图、锁。

## Decisions

### D1 新模块 `src/service/agents.ts`，只依赖 `profiles.ts`

放进服务层，纯函数，依赖通过参数注入：

- `explicitAgent(argv, env)`：与 `agent.ts` 相同的规则（`--agent <name>`、`--agent=<name>`、`SKILLS_AGENT`），返回显式指定的名字或 `undefined`。
- `isInstalled(profile, deps?)` 与 `listAgents(profiles, currentName, deps?)`：检测与列表。`deps` 含 `exists`（默认 `existsSync`）与 `home`（默认调用时的 `homedir()`）；测试显式传入。`currentName` 由调用方传入（`api.ts` 用 `AGENT_PROFILE.name`），本模块不读 Agent 常量。
- `readChoice(file, knownNames)`、`writeChoice(file, name)`：读写记住的选择。
- `resolveStartupAgent({ argv, env, choiceFile, profiles, builtinOrder, deps? })`：返回 `{ name, source }`，`source` 为 `explicit | remembered | detected | default`。
- `setStartupResolution(res)` / `getStartupResolution()`、`setChoiceFile(path)` / `getChoiceFile()`：模块内的单例状态，由 `main.ts` 在启动时设置，`api.ts` 读取。未设置时 `getStartupResolution()` 返回 `undefined`，回退逻辑在 `api.ts`（见 D3），本模块不推断。测试通过这四个函数注入状态：C2 的测试先 `setChoiceFile` 指向沙箱文件，再按需 `setStartupResolution`。

**硬约束**：本模块的全部传递依赖只能是 `profiles.ts` 与 Node 内置模块（`profiles.ts` 自身只 import `node:fs`、`node:os`、`node:path`、`smol-toml`），不得 import `agent.ts`、`config.ts`、`api.ts`、`index.ts` 或任何会 import 它们的模块，否则 Agent 会在选择之前就被固定。依赖方向：`main.ts` 和 `api.ts` 可以 import 它。核对方式：一个测试读取 `src/service/agents.ts` 与 `src/profiles.ts` 的 `import` 语句，递归检查闭包里不含上述模块。

- 备选：把解析逻辑放进 `agent.ts`。否决：`agent.ts` 是 CLI 与桌面端共享的路径常量入口，改它等于改 CLI 的启动路径，超出提案范围。
- 重复：`explicitAgent` 与 `agent.ts` 的解析各有一份，无法共享（`agent.ts` 有加载副作用）。用测试固定若干输入（`--agent x`、`--agent=x`、只有环境变量、都没有、两者都有）下两处结果一致，`agent.ts` 一侧用 `vi.resetModules()` 在隔离的 `process.argv`/环境下加载比对。

### D2 启动顺序与动态加载

`main.ts` 在顶层（所有静态 `import` 之后、窗口创建之前）依次执行：

1. 用 `app.getPath('userData')` 拼出 `<userData>/agent-choice.json`，调用 `setChoiceFile`。`userData` 在 `app.whenReady()` 之前可用；用户传 `--user-data-dir` 时文件跟随该目录，这是预期的。
2. `resolveStartupAgent(...)`，得到 `{ name, source }`，调用 `setStartupResolution`。
3. `source` 不是 `explicit` 时，设置 `process.env.SKILLS_AGENT = name`，并同时设置标记变量 `process.env.SKILLS_AGENT_BY_APP = name`。这是让随后加载的 `agent.ts` 取到结果的唯一入口（`agent.ts` 只读 argv 与环境变量）。
4. `const { dispatch } = await import('./api.js')`，之后注册 `ipcMain.handle('api', ...)`、`app.whenReady()`。

**避免“自锁”**（评审发现）：`app.relaunch()` 之后新进程可能继承第 3 步写下的 `SKILLS_AGENT`，把它误判成用户显式指定，使记住的选择被忽略、界面再也不能切换。因此 `explicitAgent` 的环境变量规则是：`SKILLS_AGENT` 有值，**且不等于** `SKILLS_AGENT_BY_APP` 时才算显式；`--agent` 参数永远算显式。这样不论重启后环境变量是继承还是丢失，结果都对：继承时标记与值相等，不算显式，仍按记住的选择重新解析；丢失时本来就没有环境变量。用户在外部自己设置的 `SKILLS_AGENT` 不会带这个标记，仍然是显式。

顺序依据：取值顺序为显式指定 > 记住的选择 > 第一个已安装的 > `workbuddy`，与提案一致。记住的选择必须指向一个已知 Agent，否则忽略并落到下一级。

顶层 `await import()` 在 Electron 33 的 ESM 主进程中可用（沙箱探针脚本已经以 ESM 主进程加上顶层 `await import()` 跑通）。`main.ts` 不再有任何静态 `import` 引入 `api.js` 或其依赖链。

- 备选：在 `main.ts` 之前再套一层启动脚本设置环境变量。否决：多一个入口文件，`package.json` 的 `main` 与启动命令都要改。
- 备选：先加载 `api.js` 再重新求值。否决：ESM 模块缓存不能重新求值。

### D3 `getAgents` 的返回结构（只新增）

```
{
  current: string,          // 不变
  profiles: string[],       // 不变
  source: 'explicit' | 'remembered' | 'detected' | 'default',   // 新增
  agents: [{ name, installed, current }]                        // 新增
}
```

`agents` 按 D6 的顺序排列。`installed` 只由 D4 的规则得出。`current`（顶层）仍等于 `AGENT_NAME`（可能是别名或大小写原样，如 `claude`），不由检测结果改写。`agents[].current` 按规范名比较：`name === AGENT_PROFILE.name`（`resolveProfile` 已把别名与大小写规范化）。`SKILLS_AGENT` 指向一个不在名单里的名字（模板兜底的未知 Agent）时，`agents` 末尾追加该 Agent 的条目（`installed` 按同一规则计算，`current: true`），保证界面里始终恰有一个当前项。

`source` 的回退在 `api.ts`：`getStartupResolution()` 有值就用它；未设置（vitest、CLI 之外的调用）时，`explicitAgent(process.argv, process.env)` 有值则为 `explicit`，否则 `default`。API 特征测试里没有 `--agent` 且环境变量已删除，所以得到 `default`，`current` 仍为 `workbuddy`，与现有断言一致。`getAgents` 里每个 profile 的检测单独 `try/catch`，出错的按“未检测到”处理，不让整个调用失败。

### D4 “已安装”的判断

`isInstalled(profile)`：`existsSync(dirname(profile.viewDir))`。例外：当 `dirname(viewDir)` 恰好是用户主目录（自定义 profile 的 `view_dir` 直接放在主目录下）时，改查 `existsSync(viewDir)`，避免所有这类 profile 都被判为已安装。只调用 `existsSync`，不创建、不读取目录内容。“主目录”取调用时传入的 `home`（生产中就是 `homedir()`，与 `profiles.ts` 加载时算出各路径用的是同一个值；测试显式传入）。

已知的不精确，可以接受：(1) 目录可能被其他工具共用（`copilot` 的 `~/.agents`）或被本工具自己写入而出现（用户在某 Agent 下同步过视图后，`~/.workbuddy` 之类就存在了），检测不区分来源。(2) 因此界面写“已检测到/未检测到目录”，不写“已安装”。这个结果只用于默认顺序和列表提示，用户始终可以手动选择任意已知 Agent。

- 备选：检查可执行文件在 `PATH` 上。否决：各 Agent 的命令名未在 profile 中记录，也没有官方确证，不属于本次范围。
- 备选：检查 `viewDir` 自身。否决：Agent 装好但还没装过技能时目录不存在，会漏判。

### D5 记住的选择：文件、格式与读写

- 位置：`<userData>/agent-choice.json`。`userData` 在 Electron 中位于 `APPDATA` 之下，沙箱启动脚本已经隔离它。
- 格式：`{ "agent": "<canonical name>" }`。
- 读：文件不存在、JSON 损坏、`agent` 不是字符串或不在已知名单中，一律视为没有记住的选择，不报错。
- 写：先写同目录的临时文件再 `rename`，避免半写；目录用 `mkdirSync(recursive)` 创建。任何一步失败都尝试删除临时文件，`setAgent` 返回 `{ ok: false, error }`，不重启。`app.relaunch()` 在旧进程退出时才启动新进程，不会出现两个实例同时读写该文件；不增加单实例锁（不属于本次范围）。
- 名字只接受 `allProfiles()` 中的规范名，不接受别名（`claude` 之类），避免同一个 Agent 有两种写法。

- 备选：存进 `~/.config/skills/config.toml`。否决：该文件属于 workbuddy 的 `configDir`，其他 Agent 读不到它，选择会随 Agent 分裂，并且违反提案“不写入任何 Agent 的配置目录”。
- 备选：存进 `~/.config/skills-desktop/`。否决：与 Electron 的 `userData` 重复，且沙箱需要另外隔离。

### D6 默认顺序

“第一个已安装”按固定顺序：内置顺序（`workbuddy`、`codebuddy`、`claude-code`、`codex`、`gemini`、`copilot`、`trae`），其后是用户自定义的 Agent（按 `agents.toml` 中的顺序）。用户自定义覆盖了某个内置名时，保持该内置名的位置。为此在 `profiles.ts` 新增 `builtinAgentNames()`，返回 `BUILTIN` 的名字列表，不改任何 profile 的内容。

- 备选：直接用 `allProfiles()` 的顺序。否决：它把用户自定义排在内置之前，与提案“内置顺序”的假设不符。

### D7 选择与重启：`setAgent`

`api.ts` 的 `dispatch` 新增 `setAgent`，参数 `{ name }`：

1. `name` 不是 `allProfiles()` 中的规范名（别名、大小写不同、未知名都算）：`{ ok: false, error: '未知的 Agent: <name>' }`。
2. 当前 `source` 是 `explicit`：`{ ok: false, error: '当前 Agent 由 --agent 或 SKILLS_AGENT 指定，需要去掉后才能在界面中切换。' }`。否则下次启动显式指定仍然优先，用户的选择不会生效，应当直接拒绝而不是默默失效。
3. `name` 等于当前 Agent 的规范名（`AGENT_PROFILE.name`）：`{ ok: true, data: { restart: false } }`，不写文件。
4. 否则 `writeChoice`，成功返回 `{ ok: true, data: { restart: true, agent: name } }`。

`main.ts` 的 IPC 处理在 `dispatch` 返回后检查：`method === 'setAgent' && result.ok && result.data.restart` 时，先置位 `restarting` 标志，再在约 100 毫秒后执行 `app.relaunch()` 与 `app.exit(0)`。`window-all-closed` 里在 `restarting` 为真时不再调用 `app.quit()`，避免与 `relaunch` 争抢。`app.relaunch()` 在退出时才启动新进程；新进程是否继承环境变量不影响结果（见 D2 的标记变量）。

写入由 `dispatch` 完成，所以 vitest 可以直接测“只写一个文件”（验收条件 5）；`main.ts` 只负责重启，不含业务逻辑。

### D8 界面

概览页的“当前 Agent”卡片显示名字与来源（例如“已检测到”“你选择的”“由环境变量指定”“默认”）。“快捷设置”下新增一行：Agent 下拉框（`名字（已检测到）` 或 `名字（未检测到）`）与“切换并重启”按钮。`source` 为 `explicit` 时下拉框与按钮禁用，旁边显示原因。点击后先 `confirm()`，说明将重启并切换，所有写入都是即时的，不会丢失；确认后立刻禁用页面上所有按钮并提示“正在切换并重启…”，避免重启前的短暂窗口里再向当前 Agent 写入。未检测到的 Agent 也允许选择（用户可能确实要在没有目录的情况下初始化它），选择时在确认框里额外提示该 Agent 的目录尚未检测到，且不同 Agent 的数据相互独立，新 Agent 下的数据可能为空。`getAgents` 返回里没有 `agents` 字段或调用失败时，概览页降级为只显示“当前 Agent”卡片，不显示选择区块，也不让整页渲染失败。

## Compatibility

- `getAgents` 保留 `current` 与 `profiles`，现有测试的断言不改。新增字段不影响旧的调用方。
- 设置了 `--agent` 或 `SKILLS_AGENT` 的启动方式行为不变，仍然优先。
- 没有记住的选择、也没有检测到任何 Agent 时，仍然是 `workbuddy`，与现状一致。
- 主要的行为差异：没有显式指定且机器上装了某个 Agent 时，桌面端不再固定用 `workbuddy`。已经在用 workbuddy 的用户（`~/.workbuddy` 存在）按顺序仍然得到 `workbuddy`，不受影响。
- CLI 不 import 新模块，CLI 基线不变。
- “检测到”的结果不写入记住的选择文件：用户没有明确选择时，每次启动都重新检测，结果会随目录的增减而变化（例如之后出现了 `~/.workbuddy`，默认就回到 `workbuddy`）。这是预期行为，界面的来源标签会写明“已检测到（未固定）”。想固定的用户在界面中选择一次即可。

## Regression Scope

- 桌面端全部 IPC 特征测试（`api-characterization`、`api-harness-characterization`）不改断言通过。
- CLI 基线 29 条与 `baseline-cli/out/` 逐文件比对。
- `main.ts` 的静态导入改为动态导入后，应用启动、`window.api` 可用、各页面渲染（沙箱手工验证，以及 `evidence` 中探针脚本的自动检查）。
- 显式 `SKILLS_AGENT` 启动时，选择被拒绝，当前 Agent 不变。

## Rollback

- 提交按检查点分开，回退用 `git revert` 对应提交。
- 回退后遗留的 `<userData>/agent-choice.json` 无害（旧版本不读它）；需要时手工删除。
- 本次没有数据迁移，没有对 Agent 目录的写入，回退不需要恢复备份。

## Checkpoints

每个检查点结束后停下，给用户看改动文件、测试结果和基线比对，用户确认后再进入下一个。

- C1：`src/service/agents.ts` 与 `builtinAgentNames()`，纯函数的单元测试：检测（含主目录例外）、读写选择（含损坏文件与未知名字）、启动顺序及各级回退、`explicitAgent`（含 `SKILLS_AGENT_BY_APP` 标记：值相等不算显式，不等或没有标记算显式，`--agent` 永远算显式）、与 `agent.ts` 解析一致（`vi.resetModules()` 隔离比对）、依赖闭包不含 `agent.ts` 与 `config.ts`。不接入任何入口。
- C2：`api.ts` 的 `getAgents` 新字段与 `setAgent`；沙箱中用 `dispatch` 的 IPC 测试。测试先调用 `setChoiceFile` 指向沙箱文件、按需 `setStartupResolution` 注入来源。覆盖别名与大小写（`--agent claude` 时 `agents` 里 `claude-code` 为当前项）、未知名字追加条目、`explicit` 拒绝、等于当前不写文件、写入后只多一个文件（内容哈希比对）。
- C3：`main.ts` 的启动顺序与重启。用探针脚本（隐藏窗口，只读）自动检查：给定记住的选择与已安装目录时，启动后 `getState.agent` 符合预期；预先设置标记变量时仍按记住的选择解析。`relaunch` 真正重启由用户在沙箱中确认。
- C4：概览页界面。用户在沙箱中走查：列表、选择、重启、再次启动沿用、连续切换两次（验证不自锁）、显式指定时禁用。同时核对 `agent-choice.json` 落在沙箱的 `APPDATA` 之下，没有跑到沙箱之外。
- C5：回归与验证记录。同时补做重构任务（`extract-shared-service`）遗留的 5b 界面走查，两个任务共用一次沙箱走查。

## Risks / Trade-offs

- [重启后继承了上一次写下的 `SKILLS_AGENT`，被误判为显式指定，选择自锁] → D2 的标记变量 `SKILLS_AGENT_BY_APP`；C1 单元测试覆盖，C3 探针覆盖，C4 沙箱中连续切换两次验证。
- [`main.ts` 改为动态加载后，某个模块意外在选择之前加载了 `agent.ts`，Agent 又固定回 `workbuddy`] → D1 的依赖闭包测试；C3 的探针在“记住的选择为 claude-code”的情况下断言 `getState.agent` 为 `claude-code`。
- [重启前的短暂窗口里用户仍可操作，写入当前 Agent 的数据] → D8 确认后立刻禁用全部按钮；写入本来就是即时的、可备份恢复，不会因重启丢失。
- [`app.relaunch()` 与 `window-all-closed` 的退出争抢] → D7 的 `restarting` 标志。
- [`explicitAgent` 与 `agent.ts` 的解析不一致] → 一致性测试（D1）。
- [检测误判：目录存在但 Agent 实际没装，或相反] → 只作为提示与默认顺序依据，用户可以手动选择任意已知 Agent；界面写“已检测到/未检测到”，不写“已安装”。
- [记住的选择指向一个后来被移除的自定义 Agent] → 读取时忽略并回退，有单元测试。
- [选择了 Agent 后，用户期待的是在现有数据里看到该 Agent 的技能] → 不同 Agent 的数据独立，新 Agent 的数据可能为空；界面在确认框中提示，空数据需要用“初始化”吸入。这不是缺陷。

## Open Questions

- Windows 下 `app.relaunch()` 在“开发模式”（`electron .`）与以后可能的打包形态下的行为是否一致，C3 先按开发模式验证；打包不在本次范围。
- 在非 Windows 平台上 `userData` 不在 `APPDATA` 之下（沙箱启动脚本目前只针对 Windows）；本次只在 Windows 上验证。

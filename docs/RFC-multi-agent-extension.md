# RFC: skill-registry 多 Agent / 多编码工具扩展设计

- 状态：Decision（已定稿，2026-08-12 完成全部决策）
- 日期：2026-08-12
- 作者：jinhsun
- 关联：README 第 14 节（`--agent` 多 Agent 支持）

---

## 1. 背景与目标

skill-registry-cli 当前以「一份内容真源（registry）+ 全局/项目两层视图（view）+ 统一场景（scene）」管理技能，已内置 `workbuddy` 与 `codebuddy` 两个 agent（`--agent` 参数，各自独立 registry / view / 配置）。

2026 年编码工具生态出现关键变化：**SKILL.md（frontmatter + Markdown 正文）成为开放事实标准**，Claude Code、Codex CLI、Gemini CLI、Copilot（IDE/CLI）、Trae、通义灵码、Cline、opencode 等均采用或兼容该规范；Copilot 官方甚至直接支持读取 `.claude/skills` 目录。这意味着本工具的核心抽象（真源 + 视图 + 场景）天然适配「一份内容、多消费方」范式，扩展其他工具的成本远低于预期。

本 RFC 目标：

1. 论证扩展可行性并给出兼容性矩阵（按接入成本分档）。
2. 设计 agent 抽象升级（字符串前缀 → agent profile）。
3. 设计格式投影层（renderer），处理非 SKILL.md 原生的工具（如 Cursor .mdc）。
4. 设计跨工具共享 registry 与统一场景管理的演进路线。
5. 明确优先级路线图（P0-P3）与风险边界。

---

## 2. 现状抽象分析

### 2.1 当前实现要点

- `agent.ts`：从 `--agent` / `SKILLS_AGENT` 解析 agent 名，写回环境变量（ESM 求值顺序依赖）。
- `config.ts`：路径由 `AGENT` 字符串模板推导：

```ts
const CONFIG_BASE = AGENT === 'workbuddy' ? 'skills' : `skills-${AGENT}`;
export const REGISTRY_DIR = join(homedir(), `.${AGENT}`, 'skills-registry');
export const VIEW_DIR = join(homedir(), `.${AGENT}`, 'skills');
export const CONFIG_DIR = join(homedir(), '.config', CONFIG_BASE);
```

- `materialize.ts`：以「含 `SKILL.md` 的目录」作为受管技能判定（`isSkillEntry`），通过 symlink（或 copy 兜底）物化，prune 只删受管技能 symlink，非技能文件受保护。
- 每个 agent **完全独立**：registry、view、config 均隔离，场景订阅不跨 agent。

### 2.2 关键洞察：解耦已就位

registry（内容真源）与 view（物化形式）已解耦，agent 只是一个路径前缀。扩展其他工具的本质是「增加一种 view 的落地约定 + 可选的内容格式投影」，registry 正文本身无需改动。

**当前缺口**：

1. 路径全靠通用模板推导，个别 agent（如 Gemini、Trae）路径约定不同，需 profile 显式覆盖。
2. `isSkillEntry` 硬编码 `SKILL.md`，对规则文件类工具（`.mdc`）不适用。
3. 无格式投影层，SKILL.md 无法降级为 Cursor 的 `.mdc` 或 Copilot 单文件 instructions。
4. 场景订阅与 registry 均按 agent 隔离，无法「一份真源、多视图同步、切一次场景全换」。

---

## 3. 兼容性矩阵（2026-08 实测/调研）

### 3.1 各工具技能加载机制一览

| 工具 | 全局目录 | 项目目录 | 格式 | 触发机制 | 兼容性 |
|---|---|---|---|---|---|
| WorkBuddy / CodeBuddy | `~/.workbuddy/skills` / `~/.codebuddy/skills` | `<proj>/.workbuddy/skills` | SKILL.md | description 匹配 + 显式引用 | 已内置 |
| Claude Code | `~/.claude/skills` | `.claude/skills` | SKILL.md | description 匹配 | A 原生 |
| Codex CLI | `~/.codex/skills` | `.codex/skills` | SKILL.md | 显式引用 / description | A 原生 |
| Gemini CLI | 自定（需实测，约 `~/.gemini/...`） | `.gemini/skills` | SKILL.md | 兼容 | A 原生 |
| Copilot (IDE) | `~/.agents/skills` | `.agents/skills`、`.github/skills`、**`.claude/skills`** | SKILL.md（agentskills.io 规范） | 显式引用 | A 原生（兼读 .claude） |
| Copilot CLI | 同 IDE | 同上 | SKILL.md | 显式引用 | A 原生 |
| Trae | `~/.traecli/skills` | `.trae/skills` | SKILL.md | description 匹配 | A 原生 |
| 通义灵码 | 待实测 | 项目内 | SKILL.md | 兼容 | A 原生 |
| Cline / opencode | `~/.claude/skills` 兼容 | 同上 | SKILL.md | 兼容 | A 原生 |
| Cursor | `~/.cursor/rules` | `.cursor/rules/*.mdc` | **.mdc**（YAML frontmatter: description/globs/alwaysApply + Markdown） | globs / 显式引用 | B 需投影 |
| Windsurf | `~/.windsurf/rules` | `.windsurf/rules` | 规则文件 | globs | B 需投影 |
| Copilot 单文件 instructions | - | `copilot-instructions.md` | 纯 Markdown（无 frontmatter） | 全局注入 | C 需拼接 |

### 3.2 分档结论

- **A 档（原生同构）**：Claude Code、Codex CLI、Gemini CLI、Copilot IDE/CLI、Trae、通义灵码、Cline、opencode。接入成本低，主要工作 = 新增 agent profile（路径约定 + marker）。
- **B 档（规则文件模型）**：Cursor（.mdc）、Windsurf。需要 renderer 把 SKILL.md 投影为单文件规则，语义有损（globs 触发 vs description 匹配），作为能力补充而非主力。
- **C 档（单文件指令）**：Copilot `copilot-instructions.md`。需要把订阅集合拼接/引用成一份指令文件。

**注意**：Copilot 官方同时支持 `.claude/skills` 作为项目级 skills 目录，即 Claude Code 的技能天然可被 Copilot 读取——这进一步印证 SKILL.md 收敛趋势，也让「Claude 技能 = 通用技能」成为可能。

---

## 4. 设计一：Agent Profile（字符串 → 描述符）

### 4.1 目标

把 `--agent <name>` 从「字符串 + 通用路径模板」升级为「内置 profile 表 + 用户可扩展」。

### 4.2 Profile 结构

```ts
interface AgentProfile {
  name: string;             // claude-code, codex, gemini, trae, copilot, cursor...
  registryDir: string;      // 真源目录（可显式指定，不再只靠模板）
  viewDir: string;          // 全局视图目录
  configDir?: string;       // 配置文件目录（默认 skills-<name>）
  projectViewName: string;  // 项目视图目录名（如 .claude, .codex, .trae）
  skillMarker: string;      // 受管技能判定文件，默认 "SKILL.md"
  viewFormat: 'native' | 'projection' | 'concat';  // 物化策略
  renderer?: Renderer;      // viewFormat != native 时生效
  aliases?: string[];       // 如 "claude" -> "claude-code"
}
```

### 4.3 内置 profile 表（草案）

| name | viewDir | projectViewName | skillMarker | viewFormat |
|---|---|---|---|---|
| workbuddy（默认） | `~/.workbuddy/skills` | `.workbuddy` | SKILL.md | native |
| codebuddy | `~/.codebuddy/skills` | `.codebuddy` | SKILL.md | native |
| claude-code | `~/.claude/skills` | `.claude` | SKILL.md | native |
| codex | `~/.codex/skills` | `.codex` | SKILL.md | native |
| gemini | `~/.gemini/skills`（待实测） | `.gemini` | SKILL.md | native |
| copilot | `~/.agents/skills` | `.agents`（.claude 亦被支持） | SKILL.md | native |
| trae | `~/.traecli/skills` | `.trae` | SKILL.md | native |
| cursor | `~/.cursor/rules` | `.cursor/rules` | .mdc | projection |
| windsurf | `~/.windsurf/rules` | `.windsurf/rules` | 规则 | projection |

### 4.4 配置存放

- 内置 profile 硬编码在代码中（常量表）。
- 用户可写 `~/.config/skills/agents.toml` 覆盖或新增 profile（`--agent <自定义名>` 生效）。
- 向后兼容：workbuddy/codebuddy 路径与现状完全一致，`--agent workbuddy` 行为不变。

### 4.5 对现有代码的影响

- `config.ts`：`REGISTRY_DIR` / `VIEW_DIR` / `CONFIG_DIR` 改为从 profile 读取，保留默认模板兜底。
- `agent.ts`：解析逻辑不变，只扩展 profile 查询与 alias 映射。
- `materialize.ts`：`isSkillEntry` 的 marker 从硬编码 `SKILL.md` 改为 `profile.skillMarker`；prune/backup/restore 逻辑全部复用。

---

## 5. 设计二：格式投影层（Renderer）

### 5.1 原则

呼应既定工程原则：「领域知识不写死在通用脚本中，领域相关信息由调用方归入对应字段再交给 renderer 渲染」。registry 只存规范内 SKILL.md，格式差异全部下沉到 renderer。

### 5.2 三类 renderer

- **native**：直接物化 SKILL.md（A 档工具）。`link: symlink | copy` 逻辑不变。
- **projection**（B 档，如 Cursor）：
  - 读取 SKILL.md 的 frontmatter（name/description/version）与正文；
  - 映射为 `.mdc`：`description` 取自 frontmatter.description，`globs` 默认留空（可配置），`alwaysApply` 可配置；
  - 注意：**这是有损降级**——mdc 是「规则」不是「技能」，无 description 自动匹配/资源目录跟随。需在输出中注明来源。
- **concat**（C 档，如 copilot-instructions.md）：
  - 把订阅集内每个技能的正文按顺序拼接/引用到单一 Markdown；
  - 保留 frontmatter 摘要作为分隔标题，支持 `@` 引用保持按需加载（如 Copilot instructions 支持引用其他文件）。

### 5.3 降级策略（与生态实践一致）

「规范内为主、规范外明示降级」：SKILL.md 中 `name`/`description`/`version`/正文跨生态通用；`allowed_tools`、`permissions`、`hooks`、脚本等规范外字段按目标工具能力投影，无法投影的丢弃并在 `doctor`/`list` 输出告警。

---

## 6. 设计三：共享 registry 与统一场景管理

### 6.1 现状 vs 目标

| 维度 | 现状（每 agent 独立） | 目标（跨工具共享） |
|---|---|---|
| registry | `~/.<agent>/skills-registry` 各一份 | **一份真源（默认开启）**，多 agent 视图各自物化 |
| 场景订阅 | 每 agent 独立 config | 全局场景订阅，一次 `skills use X` 同时物化到多个 agent 视图 |
| 技能版本 | 各 registry 各自版本 | 全局版本解析 + 每视图独立物化 |
| prune | 每 agent 各自 | 每视图各自（操作粒度仍是单 agent 或 `--all`） |

### 6.2 迁移策略

> 已决策（2026-08-12）：**共享 registry 默认开启**，统一为一份真源，多 agent 视图指向它。

- **默认共享**：全局 registry 只有一个（建议定址 `~/.skills-registry` 或沿用首个 agent 的 registry），所有 agent 的 view 均从该真源物化；
- 保留显式回退开关（`share_registry = false`）供需要隔离的存量场景使用，workbuddy 现有行为可平滑迁移；
- 存量数据迁移：把现有 `~/.workbuddy/skills-registry`、`~/.codebuddy/skills-registry` 的内容并表到共享 registry（`init` 阶段处理），避免重复物化；
- 项目侧同理：`<proj>/.<agent>/skills` 各自独立 symlink，但指向同一份 registry 正文。

### 6.3 场景联动

> 已决策（2026-08-12）：**场景订阅跨 agent 统一管理**。registry 已共享，订阅若各自独立会导致同一场景下不同工具技能集合不一致，共享失去意义。

- `skills use <scene>` 支持 `--agents a,b,c`（默认 = 当前配置的 agents 列表），切换场景时同时重建多个 view；
- **统一订阅语义**：全局场景订阅是跨 agent 的唯一真源，`add` / `remove` 操作作用于该订阅并同步物化到所有激活 agent 的 view；
- 保留单 agent 独立模式：`--agent <x>` 不带 `--agents` 时只操作该 agent 的 view（用于调试或临时隔离）；
- 未订阅场景的技能在各 view 中保留策略沿用现有 `prune=false` 语义，`--prune` 才收窄。

---

## 7. 优先级路线图

### P0：Agent Profile 抽象落地（结构性改进，为一切铺路）

- agent 字符串 → profile 表（含 marker / viewFormat / projectViewName）。
- `config.ts` / `materialize.ts` 改造成 profile 驱动。
- 补充 `--agent claude-code` 等 alias 与 `agents.toml` 用户扩展。
- 回归：workbuddy / codebuddy 的 CLI 行为不变；唯一变化是 registry 并表到共享真源（见 6.2 迁移策略），写测试覆盖。

### P1：A 档同构工具接入（低成本高价值）

- claude-code（社区最大、格式同构，实测成本最低）；
- codex、gemini（CLI 同构，路径已核实）；
- 验证：symlink 视图在目标工具 CLI 中可加载（沿用 README 14.4 实测流程）。

### P2：Copilot / Trae / 通义灵码

- copilot：优先利用其原生支持 `.claude/skills` 目录，几乎零成本；
- trae：`~/.traecli/skills` / `.trae/skills` 路径已核实；
- 通义灵码：路径待实测确认后接入。

### P3：B/C 档投影与拼接

> 已决策（2026-08-12）：**Cursor 投影本期不做**。投影是语义有损降级（技能退化为规则），ROI 低，优先投入 A 档同构工具。Windsurf 同理暂缓。C 档 concat（copilot-instructions）待 Copilot 接入实际需要时再评估。

- ~~Cursor `.mdc` projection renderer~~（已决策：暂缓）；
- copilot-instructions.md concat renderer（待评估）；
- ~~Windsurf 规则投影~~（已决策：暂缓）。

### 远期（正交维度，另起 RFC）

- 远程源/技能市场：registry 支持从 Git 源 / skills 市场拉取技能（pnpm 式 store + remote 源），与「更多工具」正交。
- Claw 生态（QClaw / OpenClaw）统一接入：与 SKILL.md 同规范，天然可复用。

---

## 8. 风险、边界与验证

### 8.1 风险

- **frontmatter 字段差异**：规范外字段投影必有信息损失，须「明示降级」而非静默丢弃。
- **symlink 应用层跟随**：CLI 类工具（Claude/Codex）通常跟随；IDE 类（Trae/Copilot IDE/Cursor）可能有缓存或不同扫描策略，**每个新 agent 接入必须实测**。
- **语义降级（B 档）**：`.mdc` 是规则不是技能，无 description 自动匹配、无资源目录跟随；用户需理解「Cursor 场景下技能退化为规则」。
- **隔离性回退**：开启共享 registry 后，需保证 prune 只删各 view 自身内容，不误伤其他 agent 视图与 registry 正文（沿用现有「非技能文件受保护」机制）。

### 8.2 明确不做（本期边界）

- 不做「万能转译器」：不为每个工具的每个字段做双向映射，只做 SKILL.md → 目标格式的单向投影。
- 不做项目完全隔离全局 view（沿用 README 11 的既有边界）。
- 不自动迁移用户手工放置、尚未进入 registry 的技能（保留 `init --apply` 显式吸入语义）；但存量多个 registry 之间的并表属于结构迁移，随共享默认开启执行（见 6.2）。

### 8.3 验证清单（每新增一个 agent 必跑）

1. `skills --agent <x> init --apply` → registry 建立；
2. `skills --agent <x> use general` → 视图接管为 symlink；
3. 在目标工具真实启动（CLI 命令 / IDE 会话）确认技能列表可加载、可调用；
4. `skills --agent <x> sync --prune` → 收窄正确、非技能文件不受影响；
5. `sync --restore` 回滚正常。

> **重要更正（2026-08-13）**：早先一度判定「`/skills` 报 No skills found」是 Claude Code 不跟随目录级 symlink 所致，并据此加了 `linkStyle='contents'`。**该判定是误判，已推翻**。真实根因是 Claude Code 自 **v2.0.73 起引入的 `/skills` TUI 回归 bug**（GitHub issue #14577，状态仍 Open，影响整个 2.1.x 线，含本机 2.1.206）：后端其实已加载技能（日志见 "Loaded N unique skills"、模型可正常调用），但 `/skills` 面板渲染为空。佐证：标准 `name`+`description` frontmatter（无需 `type:command`、无需 plugin）即合规（issue #11266）；且 `~/.claude/skills/academic-research-skills` 实为整仓误放、根目录无 `SKILL.md`，属另一回事。
>
> 因此：`linkStyle='contents'`（真实目录 + 内部分文件 symlink）**保留为防御性改进**（对 Codex/Gemini 等不跟随目录 symlink 的工具仍有价值），但它**并非本次「No skills found」的修复**。真正结论：**技能已加载可用，只是 `/skills` UI 不显示**。验证方法：直接在会话里调用技能（如输入 `/frontend-design` 或说「用 frontend-design 技能」），能调起即证明加载正常。变通：等官方修复，或临降至 ≤2.0.72。

---

## 9. 决策记录（2026-08-12 全部拍板）

1. **共享 registry 默认开启**：全局一份真源，多 agent 视图指向它；保留 `share_registry = false` 回退开关。见 6.2。
2. **场景订阅跨 agent 统一管理**：全局订阅为唯一真源，`add`/`remove`/`use` 同步物化到所有激活 agent；`--agent` 单操作模式仅用于调试隔离。见 6.3。
3. **接入优先级**：P1 claude-code 优先，再 codex/gemini；P2 copilot/trae/通义灵码，按路线图 P1→P2 顺序执行。
4. **支持用户自定义 profile**：`~/.config/skills/agents.toml` 注册自定义 agent，P0 随 profile 重构一并实现。
5. **Cursor 投影本期不做**：B 档投影是语义有损降级（技能→规则），ROI 低；Windsurf 同理暂缓。见 P3。

---

## 10. 参考

- [Claude Code Docs - Skills](https://code.claude.com/docs/en/skills)
- [GitHub Docs - Adding agent skills for GitHub Copilot](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/customize-cloud-agent/add-skills)
- [GitHub Docs - Adding agent skills for GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills)
- [Microsoft Learn - Use Agent Skills with GitHub Copilot (VS)](https://learn.microsoft.com/en-us/visualstudio/ide/copilot-agent-skills)
- [Trae CN Skill 编写规则](https://blog.csdn.net/quyunde/article/details/160475097)
- [Cursor .mdc 规则格式](https://blog.csdn.net/gitblog_01191/article/details/151697792)
- [从 Claude Code 到 QClaw：AgentSkills 规范的跨生态实践与工程取舍（腾讯云）](https://cloud.tencent.com/developer/article/2679938)
- [Skills、Rules 与 MDC：三大能力范式辨析（腾讯云）](https://cloud.tencent.com/developer/article/2625398)
- [2026 年 AI 编码 CLI 工具对比（InfoQ）](https://xie.infoq.cn/article/88aa2dba567884c287ce20af3)

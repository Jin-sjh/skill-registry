# 验证记录：desktop-ui-v2

任务起点提交：`2d4d15a`（阶段 4 开始前的提交）

## 任务验证

每个任务完成时追加一行。只有这里有通过记录的任务才能在 `tasks.md` 里打勾。

| 任务 | 运行的命令或检查 | 结果 | 备注 |
|---|---|---|---|
| 1.1 | `npx vitest run api-desktop-v2` | 通过 | **流程偏离**：测试在实现之后才写（先写了 `api.ts`，再补测试）。补救：对 `result()` 的失败转换做变异（关掉 `REFUSED` 判断），“业务失败转成 ok:false”用例失败，已还原 |
| 1.2 | `npx vitest run api-desktop-v2 static-guards`；`npx tsc --noEmit` | 通过 | `api.ts` 直接导入只剩 `../agents/resolve.js` 与 `../sdk/index.js`（静态守卫通过）。`dispatch` 改为异步（安装与更新要下载），`main.ts` 直接 `await` |
| 1.3 | `npx tsc --noEmit`；`npx vitest run service-agents-boundary static-guards`；Electron 沙箱走查 | 通过 | 去掉 `restarting` 与 `setAgent` 分支，新增 `pickDirectory`（只返回路径）；preload 暴露 `pickDirectory`。`main.ts` 静态闭包仍不含 `api.js` |
| 1.4 | `npx vitest run api-desktop-v2 api-agents` | 通过 | 见下“C0 旧测试的处理” |
| 1.5 | `npx vitest run static-guards`；`node .viberigor/changes/desktop-ui-v2/evidence/walkthrough-ui-v2.mjs` | 静态守卫 13 通过；走查 7/7 | 走查在真实 Electron 里确认：ES 模块在 `file://` 下可加载，CSP 无报错，六个导航与标题一致，范围条存在，旧方法被拒绝，IPC 失败在错误条显示，沙箱无写入，无控制台错误 |
| 1.6 | `npx tsc --noEmit`；`npm run build`；`npx vitest run` | tsc 与构建通过；86 个文件，1051 passed、0 failed、2 skipped | 文件数与用例数比阶段 5（88 个、1082）少，原因是删除了 3 个旧特征测试文件，见下 |
| 2.1 | `npx vitest run api-workbench` | 8 通过 | 先写测试后实现：新增 `configured`（首次引导判据）与 `library.import` 的 `agent` 参数两处先红后绿。**发现并修复一个既有缺陷**：`materialize` 在 dry-run 时也创建不存在的视图目录（预览有副作用，违反“预览零写入”），改为 dry-run 不建目录，并有回归用例 |
| 2.2 | 沙箱走查“C1 场景切换” | 6/6 | 真实 Electron：预览对话框列出逐 Agent 改动，预览与取消均不写文件，确认后当前场景与逐 Agent 结果显示，视图中出现技能链接 |
| 2.3 | 沙箱走查“C1 首次使用引导”“C1 迁移提示” | 6/6 与 5/5 | 引导：创建配置后进入可选导入，预览导入不写文件；迁移：预览与取消不改文件，确认后出现备份文件、提示消失、出现切换器 |
| 2.4 | `npx tsc --noEmit`；`npm run build`；`npx vitest run`；`walkthrough-ui-v2.mjs` | tsc 与构建通过；87 个文件，1059 passed、0 failed、2 skipped；走查 24/24 | 走查在沙箱主目录中运行，未触碰真实 Agent 目录 |
| 3.1 | `npx vitest run api-scenes` | 5 通过 | 先写测试：增删改名与非法名称、按面编辑、抓取预览与确认、导出遮盖与导入预览（含缺失技能、需补填的密钥）、项目固定与取消固定。`scene.capture` 的参数改为显式字段（`fromAgent`、`modelTier`、`keepModel`、`apply`），默认只预览 |
| 3.2 | 沙箱走查“C2 场景页” | 19/19 | 真实 Electron：列表、四种创建（空、复制、抓取、导入）、技能/MCP/档位编辑、导出遮盖并列出被遮盖项、导入预览、删除确认、固定与取消固定，预览与取消均不写文件。**走查暴露一个真实缺陷并已修**：确认对话框只依赖 `close` 事件，上一个对话框未关净时下一个 `showModal()` 会失败，表现为点“确认”后没有任何动作；改为按钮点击当场结算、`close` 兜底、打开前先关掉残留对话框，连跑 3 次全部通过。另给 `render()` 加序号，较早开始、较晚返回的渲染结果作废 |
| 3.3 | `npx tsc --noEmit`；`npm run build`；`npx vitest run`；`walkthrough-ui-v2.mjs` | tsc 与构建通过；88 个文件，1064 passed、0 failed、2 skipped；走查 43/43（连跑 3 次） | 沙箱主目录，未触碰真实 Agent 目录 |
| 4.1 | `npx vitest run api-library` | 7 通过（含 mcp 3 个） | 先写测试后实现。覆盖：安装预览不写注册表、同内容显示已存在、卸载必须点名版本、预览与确认不写文件、被订阅时带出订阅信息且不带 force 不执行、检查更新只读且执行必须点名、孤立版本只读且没有任何写入方法 |
| 4.2 | 沙箱走查“C3 技能库”；`npx vitest run static-guards` | 13/13 走查；守卫 13 通过 | 真实 Electron：技能表、订阅详情、安装/检查更新/更新/卸载均先预览后确认，取消不写文件；孤立版本清单区内没有任何按钮。**走查暴露一个真实缺陷并已修**：卸载预览（不带 apply）在有订阅者时返回的是 `preview` 而不是 `subscribed`（只有执行时才返回后者），页面按后者判断，导致被订阅的技能直接进入普通确认，看不到订阅信息；改为按预览里的 `subscribers` 判断，并补了断言 |
| 4.3 | `npx vitest run api-library`；沙箱走查“C3 MCP” | 走查 9/9 | 先写测试：`mcp.add`/`mcp.edit` 按合并后的整体校验（stdio 需 command、remote 需 http(s) 地址、env/headers 值必须是字符串、类型必须合法），被引用时拒绝并列出场景、force 才删除并摘引用。页面：环境变量逐行“键=值”，缺等号给出原因；删除被引用的 MCP 要经过两次确认 |
| 4.4 | `npx tsc --noEmit`；`npm run build`；`npx vitest run`；`walkthrough-ui-v2.mjs` | tsc 与构建通过；89 个文件，1071 passed、0 failed、2 skipped；走查 65/65（连跑 2 次） | 沙箱主目录，未触碰真实 Agent 目录 |
| 5.1 | `npx vitest run api-health`（agents/settings 3 个）；沙箱走查“C4 Agent 与设置” | 通过；走查 5/5 | 先写测试：模式与同步方式修改生效、非法值与未知项被拒且设置不变、覆盖路径预检（相对路径、不存在的目录被拒，存在的被接受）。**与规格的差异**：规格场景写“显示 SDK 返回的原因”，但 SDK 的 `setAgentPath` 不检查路径是否存在，所以预检放在 IPC 层（`checkAgentPath`），技能目录要已存在、MCP 与模型文件所在目录要已存在；属于界面层校验，不改 SDK。`settings.*` 新增 `agent` 参数，设置按所选 Agent 作用。走查暴露一个页面缺陷并已修：失败后 `refresh()` 会清掉错误条，现在失败时保留页面与错误条 |
| 5.2 | `npx vitest run api-health`（health/backups 3 个）；沙箱走查“C4 健康与备份” | 通过；走查 11/11 | 先写测试：悬空链接与过期副本被检出且标明修复方式；一键修复先备份，修复后复查为零错误；配置损坏被检出（错误级别），修复不改它、`fixed` 为空；备份恢复默认预览不写文件，确认后恢复，未知备份被拒。`health.*`、`backups.*` 新增 `agent` 参数（视图与投影文件按 Agent 不同）。配置损坏的页面走查未做，只在 IPC 层验证 |
| 5.3 | `npx tsc --noEmit`；`npm run build`；`npx vitest run`；`walkthrough-ui-v2.mjs` | tsc 与构建通过；90 个文件，1077 passed、0 failed、2 skipped；走查 80/80（连跑 2 次） | 沙箱主目录，未触碰真实 Agent 目录 |
| 6.1 | `node .viberigor/changes/desktop-ui-v2/evidence/walkthrough-ui-v2.mjs`；前后各生成真实 `~/.claude/skills`、`~/.codex/skills`、`~/.codebuddy/skills`、`~/.skills-registry` 及主要配置文件的内容哈希清单并 `cmp` | 80/80 步通过，退出码 0；真实目录清单（1044 个文件）前后逐字节相同 | 走查在沙箱主目录里启动真实 Electron（同时覆盖 `USERPROFILE`、`HOME`、`APPDATA`、`LOCALAPPDATA`，清空三个 Agent 配置目录变量），用 CDP `Browser.close` 关闭自己启动的进程，没有按进程名结束。覆盖：骨架、首次引导、迁移提示、场景切换、场景页、技能库、MCP、Agent 与设置、健康与备份。窗口内控制台错误为 0。六个页面均已接入，`public/` 里不再有“接入中”占位。截图 12 张在 `evidence/shots-v2/` |
| 6.2 | `node .viberigor/changes/desktop-ui-v2/evidence/check-ui-v2.mjs` | 退出码 0：浅色与深色、六页加对话框与错误条，对比度低于 4.5:1 的项 0；880×600 下溢出 0；24 类样本全部取到 | **检查发现一个真实问题并已修**：880 宽下 Agent 页的 8 列表格右边缘超出视口 10 像素（操作列不换行），改为该列允许换行后溢出为 0。迁移提示条、提示卡、标签、行内代码、警告行在沙箱里到不了，用同样的类名放了合成样本只量对比度，量完即删，这一点在脚本里有注释。脚本首次运行曾因截图收不到回应而挂住，给 CDP 命令加了 30 秒超时并让截图重试 |
| 6.3 | `grep ^import src/electron/api.ts`；`npx vitest run static-guards`；`grep` 旧方法名 | `api.ts` 只导入 `node:fs`、`node:path`、`../agents/resolve.js`、`../sdk/index.js`；守卫 13 通过；README 与架构文档里没有旧方法名 | README 第 13 与 16 节、`architecture.md` 的 electron 与 public 两行以及测试表的“桌面端”行已改为新页面与新方法。`node:fs`、`node:path` 是为覆盖路径预检引入的 |
| 6.4 | `npx tsc --noEmit`；`npm run build`；`npx vitest run`；`capture-v2.sh`、`capture-agents-v2.sh` 与冻结目录 `diff -r` | tsc 与构建通过；90 个文件，1077 passed、0 failed、2 skipped；两份 v2 基线均无差异 | CLI 输出未变（`materialize.ts` 的 dry-run 不建视图目录只影响预览，基线不含这一路径） |

### C0 旧测试的处理

| 文件 | 处理 | 原因 |
|---|---|---|
| `test/api-characterization.test.ts` | 删除 | 它断言的 `setScene`、`addScene`、`addSkill`、`sync`、`listSkills`、`storePrune` 等方法随 IPC 整体重命名而不存在。仍有价值的行为迁到 `api-desktop-v2`：`workbench.sync` 的 dryRun 不改文件、`library.orphans` 只读；其余行为（订阅写入、同步、版本选择）由 SDK 与 CLI 层测试覆盖，并将在 C1–C3 的页面 IPC 测试里按新方法重建 |
| `test/api-harness-characterization.test.ts` | 删除 | 断言的 `harness*`、`mcp*` 旧方法已不存在。MCP 的新增、列出、重复拒绝、删除迁到 `api-desktop-v2`；harness 绑定场景的断言按新模型改为 `workbench.use`（dryRun 不写文件、场景不存在被拒绝）；harness 的恢复与投影备份由 `backups.*` 在 C4 重建 |
| `test/api-scene-model.test.ts` | 删除 | 断言“隐式新建场景”和旧结构不变，两者随旧方法一起取消；场景新建改为 `scene.add`，重名被拒绝已在 `api-desktop-v2` 覆盖 |
| `test/api-agents.test.ts` | 去掉 `setAgent` 一节，保留 `getAgents` 一节 | `setAgent` 已移除（规格 `desktop-agent-selection` 删除对应需求）；`getAgents` 的原字段断言不变，仅 `dispatch` 改为异步，调用处加 `await` |

## 规格一致性

独立只读代理按 `vr-spec-verify` 逐条核对 delta 规格、11 条验收条件、24 个任务与设计 D1–D9。结果与处理：

| 级别 | 项 | 处理 |
|---|---|---|
| CRITICAL | C2 技能库页缺“导入已有技能”入口 | 已修：库页增加“导入已有技能”，先预览再确认；走查新增 2 步 |
| CRITICAL | C3 MCP 表单不随类型切换 | 已修：本地进程与远程字段按类型显示/隐藏；走查新增 2 步 |
| CRITICAL | C4 表单缺密钥提示 | 已修：表单加入“密钥放系统环境变量”提示；走查新增 1 步 |
| CRITICAL | C6 场景页缺迁移提示 | 已修：场景页未迁移时显示同一迁移提示条与入口 |
| CRITICAL | C1 工作台缺 MCP/模型“已投影”状态 | 按用户决定收窄规格：投影状态不在 SDK 对外接口里，界面层补会违反 D1；delta 规格与提案已改，后续另做 |
| CRITICAL | C5 档位无映射时场景页不提示 | 按用户决定收窄规格：场景页不提前提示，工作台切换预览与结果里已逐 Agent 标明 |
| WARNING | W1 范围条失败原因被清 | 已修（错误条改为只在下一次调用或切页时清除），IPC 层补测试 |
| WARNING | W2/W3 损坏 `config.toml` 只测了 `workbench.toml` | 已补 IPC 测试（`workbench.state` 给出原因，`health.check` 仍可用）；页面“加载失败+重试”路径未走查（见未覆盖） |
| WARNING | W4 预览与执行一致的证据偏弱 | 已补：逐 Agent 动作逐条比对（两个 Agent，归一化后相等） |
| WARNING | W5 一个 Agent 失败不影响其余 | 已补测试 |
| WARNING | W6 删除使用中的场景只显示“正在使用” | 已修：错误文字列出使用它的 Agent 与项目 |
| WARNING | W7 `api.ts` 含 MCP 校验、路径预检 | 记为偏差：校验放在 IPC 层是因 SDK 缺这两项检查；不是业务规则的重复实现。阶段 6 决定是否下沉到 SDK |
| WARNING | W8–W10、D8 与若干文字不符 | 记录，不改：更新确认框内容来自检查结果；`pin/unpin` 走 `workbench.use`；`workbench()` 每次新建只缓存 client |
| SUGGESTION | `main.ts` 旧注释 | 已修 |

已记录的已知偏差仍成立：Agent 覆盖路径存在性预检在 IPC 层；GitHub 来源安装未走查；损坏配置只在 IPC 层验证；对比度检查含合成样本。

## 回归验证

| 类别 | 命令 | 结果 | 新增失败 | 历史遗留 |
|---|---|---|---|---|
| 静态 | `npx tsc --noEmit`；`npm run build` | 通过 | 无 | 无 |
| 单元与集成 | `npx vitest run` | 91 个文件，1086 通过，0 失败，2 跳过 | 无 | 2 个跳过为既有 |
| 兼容回归 | v2 命令行基线 `capture-v2.sh`、`capture-agents-v2.sh`（C5 已比对无差异）；阶段 5 只改 `src/electron/api.ts`、`src/electron/main.ts` 注释与 `public/`，命令行入口未动 | 无差异 | 无 | 无 |
| 端到端 | `node .viberigor/changes/desktop-ui-v2/evidence/walkthrough-ui-v2.mjs` | 85/85，窗口内控制台错误 0 | 无 | 无 |
| 性能与安全 | `check-ui-v2.mjs`（880×600，亮暗两套）；`static-guards`（无内联样式与事件、库页无孤立删除）；审查查 XSS | 对比度低于 4.5:1 的项 0；溢出 0；审查未发现 HTML 注入 | 无 | 无 |

阶段 5 修复引入的测试：`test/api-stage5.test.ts`（9 项）；`api-library` 一项断言随语义调整（卸载被订阅时执行路径现在返回失败而非成功）。

## 审查

| 意见 | 来源 | 处理 |
|---|---|---|
| 应用动作失败后错误条被刷新清掉（库、健康、工作台、MCP 多处） | 审查 1 | 采纳：`call()` 开始时清、渲染不再清；切页与重试时清。走查通过 |
| 安装时首次预览带 `all`，“选择技能”对话框成死代码 | 审查 2 | 采纳：首次预览不带 `all` |
| 卸载完成提示用了预览时的备份路径 | 审查 3 | 采纳：用执行结果里的路径，确认框标明“预计位置” |
| 抓取时既不选档位也不保留模型名会抛异常 | 审查 4 | 采纳：提示后返回 |
| `workbench.use/sync` 缺 `dryRun` 时直接写入 | 审查 5 | 采纳：缺省即预览；新增测试 |
| MCP 编辑清空 args/env/headers 不生效 | 审查 6 | 采纳：编辑时显式置空 |
| `confirmDialog` 可重入，双击得到失效对话框 | 审查 7 | 采纳：已有对话框时重入直接当取消 |
| 对话框里按 Enter 等于取消 | 审查 8 | 采纳：取消按钮改为 `type="button"` |
| `ambiguous/subscribed/scene-ambiguous` 被当成成功 | 审查 9 | 采纳：加入拒绝表；新增测试；旧测试断言随之调整 |
| 未知 `agent` 名经模板适配器可写任意路径 | 审查 10 | 采纳：所有带 `agent` 的方法与 `scene.capture`/`setPath` 统一白名单；新增测试 |
| `mcp.edit` 的 patch 可带 `name` 造成键不一致 | 审查 17 | 采纳：api 层剔除；新增测试 |
| 删除使用中的场景只显示“正在使用” | 规格核对 W6 | 采纳：列出使用方；新增测试 |
| 补充：预览/执行一致、单 Agent 失败、损坏配置、项目登记的 IPC 测试 | 规格核对 W2/W4/W5/W9 | 采纳：`api-stage5.test.ts`。其中“一致”测试起初只有一个 Agent，属空检查，发现后改为真正的两个 Agent |
| 恢复冲突对话框为死代码；强制删除取消后错误条残留；设置保存循环读模块变量；引导导入跨页取 DOM；一次性提示在作废渲染里丢失；已登记路径不切换范围；`checkAgentPath`/`checkMcp` 的宽松点；更新结果不随安装失效 | 审查 11–16、18–20 | 记录不改：均为 nit，无数据丢失；留给后续 |

## QA

真实 Electron 窗口走查（CDP 驱动，沙箱主目录，三个 Agent 配置目录变量已清空）：85 步通过，窗口内控制台错误 0。真实用户目录（`~/.claude`、`~/.codex`、`~/.codebuddy`、`~/.skills-registry`）的文件清单在 C5 前后逐字节一致。亮暗两套主题、880×600 下对比度与溢出检查 0 项问题。本项目无网页前端，Electron 走查即真实路径，没有“未做真实浏览器验证”的缺口。

## 验收条件

| 验收条件 | 证据（测试名、命令输出或可观察结果） | 结论 |
|---|---|---|
| 1 六个页面 | 走查“导航与标题一致”；README 第 16 节 | 通过 |
| 2 切换预览 | `api-workbench`（预览不写文件）、`api-stage5`“预览与执行一致”（两个 Agent 逐条动作相同）、`api-stage5`“默认是预览”；走查预览/取消/确认 3 步 | 通过 |
| 3 失败显示原因 | `api-desktop-v2`（损坏 `workbench.toml`）、`api-stage5`（损坏 `config.toml`）；走查“错误条”；页面“加载失败+重试”未走查 | 通过，页面重试路径见未覆盖 |
| 4 无自由输入、范围条联动 | 走查“范围条只有登记项目”；`api-stage5`“项目登记”；“所有页面随范围变化”无专门断言 | 部分，见未覆盖 |
| 5 场景页走通 | `api-scenes`；走查 43 步场景段 | 通过；档位无映射提示按收窄后的规格在切换预览里 |
| 6 技能库确认与孤立只读 | `api-library`；走查安装/更新/卸载/孤立 + 导入入口 | 通过 |
| 7 MCP 拒绝删除被引用 | `api-library`；走查“拒绝删除并列出场景”“二次确认强制删除” | 通过 |
| 8 健康与备份 | `api-health`；走查健康与备份 10 步 | 通过 |
| 9 `api.ts` 薄封装 | 静态守卫（导入只含 fs/path/resolve/sdk）；MCP 校验与路径预检留在 IPC 层，已记为偏差 | 通过，附偏差 |
| 10 主题与对比度、无内联样式 | `check-ui-v2.mjs` 输出 0 项；`static-guards` | 通过 |
| 11 真实 Electron 走查 | 85/85，真实目录前后一致 | 通过 |

## 未覆盖的范围

- 工作台“MCP/模型已投影”状态（C1）与场景页“档位无映射”提示（C5）：已按用户决定收窄规格（delta 规格与提案已改）；需 SDK 先提供投影状态与档位映射查询，后续另做。
- GitHub 来源安装：需联网，未走查；安装流程用本地目录走查。
- 页面级“加载失败 + 重试”：只在 IPC 层验证了损坏配置，没有构造损坏配置后逐页走查。
- “范围切换后所有页面数据随之变化”：只有固定场景步骤间接覆盖，无逐页断言。
- 对比度检查中横幅、提示卡、标签、代码、警告行用合成样本（沙箱中无法自然出现）。
- 审查 nit 11–16、18–20 未改。

## 检查点

| 检查点 | 内容 | 结果 |
|---|---|---|
| C0 | IPC 薄封装、界面骨架、范围条、错误条、`main.ts` 去重启 | 1.1–1.6 完成；见上 |
| C1 | 工作台页：每 Agent 一行、场景预览与确认、首次引导、迁移提示 | 2.1–2.4 完成；见上 |
| C2 | 场景页：四种创建、按面编辑、固定、导入导出 | 3.1–3.3 完成；见上 |
| C3 | 技能库页与 MCP 页 | 4.1–4.4 完成；见上 |
| C4 | Agent 与设置页、健康与备份页 | 5.1–5.3 完成；见上 |
| C5 | 真实 Electron 走查、对比度与溢出检查、文档更新、汇总验证 | 6.1–6.4 完成；见上 |

## 交付

### 变更说明

- 桌面端改为六个页面：工作台、场景、技能库、MCP、Agent 与设置、健康与备份。场景切换作用于全部检测到的 Agent，先预览、确认后才写文件，并逐 Agent 显示结果。
- 项目范围条只列出在 `workbench.toml` 里登记的项目；界面可登记（目录选择器）与取消登记，取消登记不删除项目文件。
- 不再提供“选择 Agent 并重启”和 Agent 下拉框；已存在的“记住的选择”文件仍按原顺序被读取，不删除。
- 修复：`--dry-run` 切换场景时不再创建尚不存在的视图目录。
- 升级注意：未迁移的旧配置会在工作台与场景页顶部提示，确认后才迁移，改写前的文件按 `*.pre-scene-model.<时间戳>` 备份。
- 本版未交付：指令文件、知识库、环境变量三个配置面（另立 `scene-facets`）；工作台的 MCP/模型“已投影”状态与场景页档位映射提示（需 SDK 先提供查询）。

### 状态

| 步骤 | 状态 | 链接或说明 |
|---|---|---|
| 正式规格已同步 | 已完成 | 新增 `desktop-workbench`、`desktop-scene-editor`、`desktop-library-health`；`desktop-agent-selection` 移除“在界面中选择并记住 Agent”“概览页的 Agent 区块”，Purpose 已改 |
| 推送 | 已完成 | 远端分支 `feat/desktop-ui-v2`，最终指向 `024efa5` |
| PR | 已完成 | 用户在网页开，合并自 `feat/desktop-ui-v2`：https://github.com/Jin-sjh/skill-registry/pull/6 |
| 合并 | 已完成 | 合并提交 `cb5981a`（Merge pull request #6），`origin/main` 包含 `024efa5` |
| 发布 | 未做 | 本次未要求发布 |
| 范围外问题 | 暂缓 | I-010（`smol-toml` 公告）、I-011（注册表根目录悬空链接导致 INTERNAL）。用户认为影响不大，都暂缓，留到下一个任务的阶段 6 再问 |

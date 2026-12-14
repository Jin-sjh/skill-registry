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

（阶段 5 填写）

## 回归验证

| 类别 | 命令 | 结果 | 新增失败 | 历史遗留 |
|---|---|---|---|---|

## 审查

| 意见 | 来源 | 处理 |
|---|---|---|

## QA

（阶段 5 填写）

## 验收条件

| 验收条件 | 证据（测试名、命令输出或可观察结果） | 结论 |
|---|---|---|

## 未覆盖的范围

（阶段 5 填写）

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

| 步骤 | 状态 | 链接或说明 |
|---|---|---|
| 正式规格已同步 | | |
| PR | | |
| 合并 | | |

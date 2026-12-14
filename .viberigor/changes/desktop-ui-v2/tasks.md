# Tasks

检查点见 design.md：C0 = 第 1 组，C1 = 第 2 组，C2 = 第 3 组，C3 = 第 4 组，C4 = 第 5 组，C5 = 第 6 组。每组结束停下，等用户确认。

## 1. C0 IPC 薄封装与界面骨架

- [x] 1.1 先写失败的测试：新 IPC 方法的清单与返回形状（`{ ok, data|error }`），并断言旧方法名不存在
  - Files: `test/api-desktop-v2.test.ts`（新）
  - Steps: 列出新方法名（workbench.state、workbench.use、projects.*、scene.*、library.*、mcp.*、agents.*、settings.*、health.*、backups.*）→ 沙箱用户目录夹具 → 断言未知方法返回错误、旧方法 `harnessUse`、`setAgent` 等不再被接受
  - Verify: `npx vitest run api-desktop-v2` 先失败
- [x] 1.2 重写 `api.ts` 为薄封装并实现全部新方法（只经 SDK 入口与 `agents/resolve`）
  - Files: `src/electron/api.ts`
  - Steps: 删除旧方法与胶水函数 → 按 design D1 分组实现 → `SdkError` 与业务失败转 `{ ok:false, error }` → 缓存 `Client` 与 `Workbench`
  - Verify: `npx vitest run api-desktop-v2 static-guards`；`grep -n "from '\.\./" src/electron/api.ts` 只剩 `../agents/resolve.js`、`../sdk/index.js` 与类型导入
  - Depends on: 1.1
- [x] 1.3 `main.ts`：去掉 `setAgent` 的重启分支，新增只返回路径的目录选择 IPC
  - Files: `src/electron/main.ts`、`src/electron/preload.cts`（如需）、`test/service-agents-boundary.test.ts`
  - Steps: 删除 restarting 逻辑 → 加 `dialog.showOpenDialog` 的 IPC → 确认 `main.ts` 静态闭包仍不含 `api.js`
  - Verify: `npx vitest run service-agents-boundary static-guards`
  - Depends on: 1.2
- [x] 1.4 把旧的 api 特征测试迁到新方法，逐处写明原因
  - Files: `test/api-characterization.test.ts`、`test/api-harness-characterization.test.ts`、`test/api-agents.test.ts`、`test/api-scene-model.test.ts`
  - Steps: 逐个断言映射到新方法 → 每处修改在 verification.md 写明原因 → `getAgents` 的原字段断言保持
  - Verify: `npx vitest run api-`
  - Depends on: 1.2
- [x] 1.5 界面骨架：`core.js`（`call`、错误条、确认对话框、转义）、入口路由、范围条（项目列表的添加与移除）、六页占位
  - Files: `public/ui.html`、`public/ui.js`、`public/core.js`、`public/pages/*.js`、`public/ui.css`
  - Steps: 先写 `static-guards` 对 `public/` 的断言（无内联 `style`、无 `on*=` 属性）→ 实现骨架 → 错误条在 IPC 失败时显示原因
  - Verify: `npx vitest run static-guards`；用损坏的 `config.toml` 构造夹具，页面显示原因（IPC 层测试）
  - Depends on: 1.2
- [x] 1.6 C0 检查点：构建与全量测试
  - Files: 无
  - Steps: `npm run build`；`npx vitest run`
  - Verify: 两者通过；写入 verification.md 的 C0 行
  - No test needed: 汇总核对
  - Depends on: 1.3、1.4、1.5

## 2. C1 工作台页

- [x] 2.1 `workbench.state` 与 `workbench.use` 的 IPC 测试与实现（逐 Agent 状态、预览、执行、迁移提示字段）
  - Files: `src/electron/api.ts`、`test/api-desktop-v2.test.ts`
  - Steps: 先写失败的测试：三 Agent 夹具的状态行、`dryRun` 不写文件、确认后结果与预览一致、一个 Agent 失败不影响其余、未迁移时带 `migration`
  - Verify: `npx vitest run api-desktop-v2 -t workbench`
  - Depends on: 1.2
- [x] 2.2 工作台页渲染：当前场景、每 Agent 一行、场景切换器、预览与确认、逐 Agent 结果
  - Files: `public/pages/workbench.js`、`public/ui.css`
  - Steps: 渲染 `workbench.state` → 切换器调用 `dryRun` 展示预览 → 确认调用执行 → 失败显示原因
  - Verify: 沙箱走查片段（C1）：预览前后文件不变，确认后与预览一致
  - Depends on: 2.1、1.5
- [x] 2.3 首次使用引导与迁移提示
  - Files: `public/pages/workbench.js`、`src/electron/api.ts`
  - Steps: 无配置时显示引导（检测、创建 `general`、可选导入并预览）→ 有旧配置时显示迁移提示（预览、确认、备份位置）
  - Verify: IPC 层测试；沙箱走查片段：未确认前配置文件不变
  - Depends on: 2.2
- [x] 2.4 C1 检查点
  - Files: `.viberigor/changes/desktop-ui-v2/evidence/`（走查脚本骨架）、verification.md
  - Steps: 写 `walkthrough-ui-v2.mjs` 的骨架并跑工作台部分；构建与全量测试
  - Verify: 走查通过，真实 Agent 目录不变；`npx vitest run` 通过
  - No test needed: 汇总核对
  - Depends on: 2.3

## 3. C2 场景页

- [x] 3.1 `scene.*` IPC 测试与实现（list、show、add、remove、rename、setModel、addMcp、removeMcp、capture、export、import、pin、unpin）
  - Files: `src/electron/api.ts`、`test/api-desktop-v2.test.ts`
  - Steps: 先写失败的测试：重名与不合法名称不写文件、抓取需确认档位、`general` 删除被拒、导出遮盖密钥、导入缺失技能给提示、固定后项目视图不随全局变
  - Verify: `npx vitest run api-desktop-v2 -t scene`
  - Depends on: 1.2
- [x] 3.2 场景页渲染：列表、四种创建方式、按面编辑、固定与取消固定（预览加确认）、导入与导出
  - Files: `public/pages/scenes.js`、`public/ui.css`
  - Steps: 列表与删除确认 → 创建表单 → 面编辑（技能、MCP、档位）→ 固定 → 导入导出并列出被遮盖项与脱敏说明
  - Verify: 沙箱走查片段：四种创建、编辑、固定、导入导出往返
  - Depends on: 3.1、1.5
- [x] 3.3 C2 检查点
  - Files: verification.md、走查脚本
  - Steps: 走查场景部分；构建与全量测试
  - Verify: 走查通过；`npx vitest run` 通过
  - No test needed: 汇总核对
  - Depends on: 3.2

## 4. C3 技能库与 MCP

- [x] 4.1 `library.*` IPC 测试与实现（list、why、install、import、checkUpdate、update、uninstall、orphans）
  - Files: `src/electron/api.ts`、`test/api-desktop-v2.test.ts`
  - Steps: 先写失败的测试：预览不写注册表、卸载必须点名版本、被订阅时返回订阅信息、孤立版本无写入方法
  - Verify: `npx vitest run api-desktop-v2 -t library`
  - Depends on: 1.2
- [x] 4.2 技能库页渲染：表格、行详情、安装更新卸载的预览与确认、孤立版本只读
  - Files: `public/pages/library.js`、`public/ui.css`
  - Steps: 渲染表格与详情 → 动作的预览与确认 → 孤立版本清单（无删除入口）
  - Verify: `static-guards` 断言页面源码无孤立版本删除动作；沙箱走查片段
  - Depends on: 4.1、1.5
- [x] 4.3 `mcp.*` IPC 测试与实现，MCP 页渲染
  - Files: `src/electron/api.ts`、`public/pages/mcp.js`、`test/api-desktop-v2.test.ts`
  - Steps: 先写失败的测试：被引用时拒绝并列出引用场景、`force` 需二次确认、类型切换校验、多个环境变量逐条 → 实现页面表单
  - Verify: `npx vitest run api-desktop-v2 -t mcp`；沙箱走查片段
  - Depends on: 1.2、1.5
- [x] 4.4 C3 检查点
  - Files: verification.md、走查脚本
  - Steps: 走查技能库与 MCP 部分；构建与全量测试
  - Verify: 走查通过；`npx vitest run` 通过
  - No test needed: 汇总核对
  - Depends on: 4.2、4.3

## 5. C4 Agent 与设置、健康与备份

- [x] 5.1 `agents.*`、`settings.*` IPC 测试与实现，Agent 与设置页渲染
  - Files: `src/electron/api.ts`、`public/pages/agents.js`、`test/api-desktop-v2.test.ts`
  - Steps: 先写失败的测试：不存在的覆盖路径被拒绝、模式与同步方式修改生效、各面支持状态显示 → 页面
  - Verify: `npx vitest run api-desktop-v2 -t "agents|settings"`；沙箱走查片段
  - Depends on: 1.2、1.5
- [x] 5.2 `health.*`、`backups.*` IPC 测试与实现，健康与备份页渲染
  - Files: `src/electron/api.ts`、`public/pages/health.js`、`test/api-desktop-v2.test.ts`
  - Steps: 先写失败的测试：悬空链接与过期副本被检出、一键修复后复查通过、损坏配置不被自动修复、恢复前预览不写文件 → 页面
  - Verify: `npx vitest run api-desktop-v2 -t "health|backups"`；沙箱走查片段
  - Depends on: 1.2、1.5
- [x] 5.3 C4 检查点
  - Files: verification.md、走查脚本
  - Steps: 走查这两页；构建与全量测试
  - Verify: 走查通过；`npx vitest run` 通过
  - No test needed: 汇总核对
  - Depends on: 5.1、5.2

## 6. C5 真实 Electron 走查与交付前自检

- [ ] 6.1 完整沙箱走查 `walkthrough-ui-v2.mjs`：六页逐页点击，窗口内无控制台错误，截图归档
  - Files: `.viberigor/changes/desktop-ui-v2/evidence/walkthrough-ui-v2.mjs`、截图
  - Steps: 同时覆盖 `USERPROFILE`、`HOME`、`APPDATA`、`LOCALAPPDATA`，清空三个 Agent 配置目录变量 → CDP 驱动 → 记录每步反馈 → 不按进程名结束 Electron
  - Verify: 脚本退出码 0；前后核对真实 `~/.claude`、`~/.codex`、`~/.codebuddy` 不变
  - Depends on: 5.3
- [ ] 6.2 主题、对比度与溢出检查
  - Files: `.viberigor/changes/desktop-ui-v2/evidence/check-ui-v2.mjs`（沿用旧脚本）
  - Steps: 浅色与深色、880×600 下六页的对比度（不低于 4.5:1）与溢出检查
  - Verify: 无低于 4.5:1 的项，溢出为 0
  - Depends on: 6.1
- [ ] 6.3 `api.ts` 无业务逻辑的核对与文档更新
  - Files: `README.md`（桌面端一节）、`.viberigor/artifacts/project/architecture/architecture.md`（桌面端 IPC 一节）
  - Steps: `grep` 核对 `api.ts` 不再直接导入底层模块 → README 与架构文档改为新页面与新方法
  - Verify: `npx vitest run static-guards`；文档里没有旧方法名
  - No test needed: 文档
  - Depends on: 5.3
- [ ] 6.4 汇总验证并填写 verification.md 的任务与验收证据草稿
  - Files: `.viberigor/changes/desktop-ui-v2/verification.md`
  - Steps: 全量 `npm run build`、`npx vitest run`、两份 v2 基线 `diff -r`（CLI 应无差异）
  - Verify: 全部通过，差异为 0
  - No test needed: 汇总核对
  - Depends on: 6.1、6.2、6.3

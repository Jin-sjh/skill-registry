# Tasks

前端没有单元测试框架，本需求的任务都标 `No test needed`，验证靠第 1 组建立的沙箱走查脚本、静态比对、`npm run build` 与 `npm test`。走查脚本必须先在重构前的界面上跑出基准，所以排在最前。

## 1. 走查脚本与改动前基准

- [x] 1.1 写沙箱走查脚本 `evidence/walkthrough-ui.mjs`
  - Files: `.viberigor/changes/desktop-ui-redesign/evidence/walkthrough-ui.mjs`
  - Steps: 参照 `archive/2026-12-09-desktop-agent-detection/evidence/launch-sandbox.mjs` 与 `probe-startup.mjs`：临时用户目录（同时覆盖 `USERPROFILE`、`HOME`、`APPDATA`、`LOCALAPPDATA`），预置 `.claude`、`.codex`、demo 技能、一个带 `.git` 与 `.skills.toml` 的项目目录；`--remote-debugging-port` 启动 Electron，用 CDP 按固定顺序驱动六页的全部 `data-action`（概览：切换场景、模式、链接、共享注册表、Agent 确认框取消；初始化：预览与应用；技能：添加、移除、同步、定位、诊断；Harness：创建、设场景、设模型、加与移除 MCP、切换 dry-run、回滚、删除；MCP：新增 stdio 与 remote、删除）。`confirm()` 用 CDP 的 `Page.javascriptDialogOpening` 处理。每步结束后对沙箱目录做文件快照（相对路径加内容哈希）并记录页面上出现的反馈文本。支持参数：`--out <目录>`、`--theme light|dark`、`--size WxH`、`--shots`（截六页图）。结束时关闭应用并删除临时目录
  - Verify: `node .viberigor/changes/desktop-ui-redesign/evidence/walkthrough-ui.mjs --out <目录>` 退出码 0，输出每步快照与六页截图；连续运行两次的快照逐步一致（脚本是确定性的）；结束后无残留进程与临时目录
  - No test needed: 验证工具本身，由重复运行的一致性验证
- [x] 1.2 在重构前的界面上跑出基准
  - Files: `.viberigor/changes/desktop-ui-redesign/evidence/before/`（快照 JSON 与六页浅色深色截图）
  - Steps: 确认 `public/` 尚未改动（`git diff --stat public/` 为空），`npm run build` 后运行脚本，输出到 `evidence/before/`
  - Verify: `evidence/before/` 有每步快照与截图；`git diff --stat public/` 为空
  - No test needed: 采集基准
  - Depends on: 1.1

## 2. 主题、外壳与通用组件

- [x] 2.1 重写 `ui.css`：主题变量与通用组件
  - Files: `public/ui.css`
  - Steps: 按设计 D1 定义浅色变量与 `prefers-color-scheme: dark` 覆盖，`color-scheme: light dark`；按 D3 写按钮（主、次、危险及 hover、active、focus-visible、disabled 四态）、`.field`（含 `.wide`、`.grow`）、`.group`、`label.inline`、`.row`、`.cards`/`.card`、`.section`、表格、`.tag`、`.tip`、`.log`（含 `.flash` 提示条变体与 `.feedback` 间距）、`.empty`；组件样式不写颜色字面量；全部不用内联样式也能成立。保持 CRLF
  - Verify: `file public/ui.css` 显示 CRLF；`grep -nE "#[0-9a-fA-F]{3,8}" public/ui.css` 的命中全部位于变量定义块内；`npm run build` 通过
  - No test needed: 样式，由第 6 组走查与截图验证
  - Depends on: 1.2
- [x] 2.2 外壳：`ui.html`、`ICONS` 与导航、`render` 的反馈包装
  - Files: `public/ui.html`、`public/ui.js`
  - Steps: `ui.html` 改成侧栏（品牌、导航、底部项目目录）加主区，`id`（`app`、`sidebar`、`nav`、`panel`、`projectRoot`）、占位文字、标题文字不变，CSP 不改；`ui.js` 增 `ICONS`（内联 SVG，`stroke="currentColor"`），导航按钮渲染加图标，`data-view` 与点击逻辑不变；`render()` 的 `head` 去掉内联 `style` 占位，改用 `.feedback`，`flash` 生成的 span 外加 `.log.flash`。不动 `onAction`
  - Verify: `git diff public/ui.js` 中 `call(` 的方法名与参数键无增减；`grep -n 'style="' public/ui.html public/ui.js` 为空（此任务范围内的两处已消除，其余在后续任务中消除，每个任务结束时该命令的命中数只减不增）；`npm run build` 通过；沙箱启动后能看到新外壳并能切换六个导航页
  - No test needed: 前端结构与样式
  - Depends on: 2.1

## 3. 概览与初始化页

- [x] 3.1 重写 `viewOverview` 与 `agentControls` 的模板
  - Files: `public/ui.js`
  - Steps: 按设计 D5.1 排版：七张指标卡（Agent 卡含来源标签）、快捷设置按 `.group` 分组、Agent 切换组与显式指定时的说明 `.tip`。保留的行为（依据 `desktop-agent-detection` 的 spec“概览页的 Agent 区块”）：`SOURCE_LABELS` 来源标签、`ov_agent` 下拉的 `data-installed`、“切换并重启”按钮与确认框文案、确认后禁用全部操作并显示“正在重启应用，请稍候…”、显式指定时禁用并说明、`getAgents` 失败时降级为只显示当前 Agent。所有 `id`、`data-action`、按钮文案不变
  - Verify: `git diff public/ui.js` 中 `viewOverview`、`agentControls` 之外的函数无改动，`onAction` 无改动；对照 spec 的 Agent 区块各场景逐条静态核对并记入 `verification.md`；沙箱里概览页渲染正常，浅色与深色各看一遍
  - No test needed: 前端模板
  - Depends on: 2.2
- [x] 3.2 重写 `viewInit` 的模板
  - Files: `public/ui.js`
  - Steps: 按 D5.2：`.tip` 说明、分区内两个勾选（`init_apply`、`init_proj`）加主按钮“运行”。文案不变
  - Verify: `git diff` 仅 `viewInit`；沙箱里初始化页渲染正常，预览运行后页首出现日志
  - No test needed: 前端模板
  - Depends on: 2.2

## 4. 技能、MCP、诊断页

- [x] 4.1 重写 `viewSkills` 的模板
  - Files: `public/ui.js`
  - Steps: 按 D5.3：两张表（订阅与作用域用标签，数量在标题里），警告日志，“添加订阅”“移除订阅”各一个分区（名称 `.field.wide`、场景、项目级勾选、按钮），“同步视图”“定位与诊断”分区；去掉内联 `style`。所有 `id`（`sk_name`、`sk_scene`、`sk_proj`、`rm_*`、`sy_*`、`why_name`）、`data-action`、文案不变
  - Verify: `git diff` 仅 `viewSkills`；`grep -c 'style="' public/ui.js` 比任务 2.2 结束时减少
  - No test needed: 前端模板
  - Depends on: 2.2
- [x] 4.2 重写 `viewMcp` 与 `viewDoctor` 的模板
  - Files: `public/ui.js`
  - Steps: 按 D5.5、D5.6：已注册表（类型标签、详情可折行、危险小按钮“删除”）；“新增”分区两列网格；诊断页每条发现一块日志卡，空状态沿用“无发现”。`id`（`m_name`、`m_type`、`m_cmd`、`m_args`、`m_env`、`m_headers`、`m_url`、`m_desc`）、`data-action`、文案不变
  - Verify: `git diff` 仅这两个函数；沙箱里 MCP 页与诊断页渲染正常
  - No test needed: 前端模板
  - Depends on: 2.2

## 5. Harness 页

- [x] 5.1 重写 `viewHarness` 的模板
  - Files: `public/ui.js`
  - Steps: 按 D5.4：“新建”分区；每个 harness 一张卡片：头部（名称、“激活”标签、摘要行含带 × 的 MCP 标签）、三个编辑组（场景、模型、加 MCP）、底部操作栏（dry-run 勾选、“切换”主、“回滚”次、“删除”危险靠右）。动态 `id`（`hscene_<name>`、`hmodel_<name>`、`hmcp_<name>`、`hdry_<name>`）与 `data-name`、`data-mcp`、`data-action` 不变，名称仍经 `esc()`；无 harness 时空状态文案“暂无 harness”不变
  - Verify: `git diff` 仅 `viewHarness`；沙箱里创建两个 harness 后页面渲染正常，卡片在 880 宽下不溢出
  - No test needed: 前端模板
  - Depends on: 2.2

## 6. 走查与验收

- [x] 6.1 改后走查并与基准比对
  - Files: `.viberigor/changes/desktop-ui-redesign/evidence/after/`、`.viberigor/changes/desktop-ui-redesign/verification.md`
  - Steps: `npm run build` 后用 `walkthrough-ui.mjs` 跑出改后快照；与 `evidence/before/` 逐步比对沙箱文件快照与反馈文本；静态比对 `ui.js` 的 `call(` 方法名与参数键（对起点提交）；检查 `package.json` 的 `dependencies` 与 `public/` 外部引用无变化
  - Verify: 每一步文件快照与基准一致，反馈文本一致；静态比对无增减；`git diff <起点> -- package.json` 为空
  - No test needed: 验证与记录
  - Depends on: 3.1、3.2、4.1、4.2、5.1
- [x] 6.2 浅色、深色、最小窗口检查
  - Files: `evidence/after/`、`verification.md`
  - Steps: 用脚本分别模拟浅色与深色（`Emulation.setEmulatedMedia`）、880×600（`setDeviceMetricsOverride`）各对六页截图；检查 `scrollWidth <= clientWidth`；用脚本量取主要文字与按钮的对比度（不低于 4.5:1），写入 `verification.md`；另核对 `getAgents` 失败降级与显式指定两种状态（沿用 `probe-startup.mjs` 的 (f)(g) 做法）
  - Verify: 六页在三种条件下均无横向溢出，对比度全部达标，两种 Agent 状态渲染正确；截图齐全
  - No test needed: 验证与记录
  - Depends on: 6.1
- [x] 6.3 全量构建与测试、用户验收
  - Files: `verification.md`
  - Steps: 运行 `npm run build`、`npm test`，对照基线（跳过数不增加）；把浅色深色截图发给用户，请用户在沙箱窗口中亲自看一遍并答复观感是否明显改善
  - Verify: `npm run build` 通过；`npm test` 无新增失败；用户答复已记入 `verification.md`
  - No test needed: 验证与记录
  - Depends on: 6.2

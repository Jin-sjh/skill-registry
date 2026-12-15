# PR 描述草稿：desktop-ui-v2

**1. 需求文档与关联任务**
- 需求文档：`.viberigor/changes/desktop-ui-v2/proposal.md`
- 关联 Issue：无

**2. 功能描述**
桌面端界面按场景模型重做：六个页面（工作台、场景、技能库、MCP、Agent 与设置、健康与备份）。场景切换作用于全部检测到的 Agent，先预览、确认后才写文件，并逐 Agent 显示结果。去掉“选择 Agent 并重启”。

**3. 修改范围**
- `src/electron/`：`api.ts` 改成薄封装；`main.ts` 去掉重启逻辑；`preload.cts` 新增目录选择。
- `public/`：拆成 `ui.js`、`core.js` 和 6 个 `pages/*.js`；样式与 CSP 保持无内联。
- `src/materialize.ts`：`--dry-run` 不再创建尚不存在的视图目录。
- `test/`：新增 `api-*` 测试 6 个文件和静态守卫，删除 3 个旧的特征测试。
- `.viberigor/`：规格、变更记录与走查证据。

有意未改动：指令文件、知识库、环境变量三个配置面（另立 `scene-facets`）；MCP/模型“已投影”状态和档位映射提示（需 SDK 先提供查询）。

**4. 实现方案**
见 `design.md` D1–D9。IPC 直接映射 SDK，预览与确认是同一个 `workbench.use` 调用，只差 `dryRun`。项目范围条是会话状态，只列已登记项目。

**5. 测试与验证**
- `npx tsc --noEmit`、`npm run build` 通过。
- `npx vitest run`：91 个文件，1086 通过，0 失败，2 跳过。
- Electron 真实窗口走查 85/85，控制台错误 0；真实用户目录前后逐字节一致。
- 对比度低于 4.5:1 的项 0；880×600 溢出 0。
- 命令行基线无差异。
- CI：无。

**6. 影响与风险**
- 桌面端内部 IPC 方法名全部替换，旧方法名不再可用；命令行与 SDK 不变。
- 回退：还原这 15 个提交即可。已存在的“记住的选择”文件不删除。

**7. 效果展示**
截图在 `.viberigor/changes/desktop-ui-v2/evidence/shots-v2/`。

**8. 其他说明**
- 已知偏差：Agent 覆盖路径的存在性预检和 MCP 校验放在 IPC 层，因为 SDK 没有这两项检查。
- 未走查：GitHub 来源安装、页面级“加载失败+重试”。
- 审查中的 nit 项未改，记录在 `verification.md`。
- 范围外问题 I-010、I-011 已暂缓。

**9. 提交前自检**
- [x] PR 只包含本任务的改动
- [x] 类型检查和测试已在最终提交上运行
- [x] 验收条件逐条有证据
- [x] 正式规格和 README 已更新，没有 CHANGELOG
- [x] 第 6 节写明了影响和回退
- [x] diff 里没有密钥或个人数据

🤖 Generated with [Claude Code](https://claude.com/claude-code)

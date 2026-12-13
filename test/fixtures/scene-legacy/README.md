# scene-legacy 夹具

scene-model 迁移的输入：旧代码在真实使用中会留下的多 Agent 配置。由 `build.ts` 在沙箱主目录里构造（`harness.lock` 与投影文件记录绝对路径，不能存成静态文件）。共享注册表固定有 `demo-alpha`、`demo-beta`、`demo-gamma` 各 1.0.0（`baseline-final` 除外）。

| 夹具 | Agent | 覆盖的迁移规则（design.md D3） |
|---|---|---|
| `basic` | workbuddy | 宽松模式空 `general` 展开为全部技能 |
| `multi-same` | workbuddy、claude-code、codex | 同名同内容场景合并为一份 |
| `multi-diff` | workbuddy、claude-code、codex | 同名不同内容：内置顺序第一个为共享定义，其余写覆盖；codex 当前在空 `general` 上 |
| `harness` | claude-code | harness 与已有场景同名不同内容时改名 `dev-harness` 并记 `harness_aliases`、改写 `harness.lock`；不同名的 harness 直接成为场景；模型写成覆盖 |
| `harness-dangling` | workbuddy、claude-code | `active_harness` 指向引用不存在场景的 harness（基线第 20、21 条），以及指向已删除的 harness；`active_scene` 保持原值 |
| `active-missing` | workbuddy | `active_scene` 指向不存在的场景：以该名新建场景并展开 |
| `mcp-conflict` | workbuddy、claude-code | 同名不同内容的 MCP：库内改名，`server_name` 保持 `search` |
| `strict` | workbuddy | 严格模式空订阅不展开 |
| `no-share` | workbuddy、codex | `share_registry=false`：按该 Agent 自己的注册表展开 |
| `unconfigured` | workbuddy、claude-code | 检测到但没有配置的 Agent：迁移时建配置，生效结果仍为全部技能 |
| `project` | claude-code | 项目 `.skills.toml` 以场景名为键的追加：场景不改名，项目订阅照常生效 |
| `baseline-final` | workbuddy | `capture.sh` 跑完后的沙箱状态（含 harness 与 MCP 定义库、悬空 harness） |

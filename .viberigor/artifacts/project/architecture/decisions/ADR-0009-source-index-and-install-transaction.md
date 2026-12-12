# ADR-0009: 技能来源记在注册表的来源索引里，入库走暂存加改名的事务

## Status
Accepted

## Date
2026-12-11（registry-foundation；详细设计见 `.viberigor/changes/archive/2026-12-12-registry-foundation/design.md` 的 D2–D6）

## Context
原来的注册表只能通过 `init --apply` 吸入已有视图，没有记录技能从哪里来，也就无法检查更新。新增的 `install` 要支持本地目录、ZIP 文件或地址、GitHub 仓库，`update` 要能重新读取原来源判断有无更新，`uninstall` 要能连同来源一起备份。同时，桌面端和命令行可能同时写注册表；Windows 上目录被占用时改名会失败；下载的 ZIP 可能带有跳出目录的路径或超大内容。

## Decision
- 来源记录放在注册表根目录的 `.skills-sources.toml`：每个技能版本一条，含来源类型（`github`、`zip`、`local`、`import`）、位置、可选的 ref 与子路径、树哈希和安装时间。写入用临时文件加改名，写前以 `O_EXCL` 创建 `.skills-sources.lock`，锁超过 10 分钟视为残留可接管，拿不到锁最多等 5 秒。读取损坏时抛 `REGISTRY_INDEX_CORRUPT`，不当作“没有记录”。
- 来源比较用新的树哈希 `hashTree`（按相对路径排序，包含路径与长度），`.skills.lock` 与链接状态继续用原来的 `hashSkillDir`。
- 入库事务：来源先取到注册表根目录下点开头的暂存目录，校验名字、版本、路径安全与大小上限，再逐个改名换入 `<name>/<version>/`；任一步失败就删除本次换入的目录，索引不写。改名被占用时中止并回滚，不退回“复制加删除”。暂存目录在命令结束时尽力删除；残留只在带 `--apply` 的命令开始时、且超过 1 小时才清理。
- 同名同版本已存在时不覆盖：内容相同跳过（缺少同一来源的记录时补写本次来源），不同则拒绝并提示用 `update`。
- ZIP 用运行时依赖 `fflate` 的流式解压，按实际解出的字节计数；GitHub 用有文档的 `api.github.com/repos/<owner>/<repo>/zipball/<ref>`，只支持公开仓库，不读令牌。

## Alternatives Considered
- 在版本目录里放 `.skill-source.toml`：会成为技能内容的一部分，被链接进视图、改变内容哈希。否决。
- 记进 `.skills.lock`：锁属于视图，一个注册表对应多个视图，且锁的格式是对外契约。否决。
- 直接改 `hashSkillDir`：会让已有锁里的哈希全部失效，副本都被判为过期。否决。
- 自写 ZIP 解析或调用系统 `tar`、`git`：前者要维护安全敏感的解析器，后者平台差异大。否决，改为新增 `fflate`（用户确认）。

## Consequences
- `update` 能跟踪从 GitHub 和本地路径安装的技能；ZIP 来源只能提示重新 `install`；升级前已有的技能没有来源记录，需要从来源再 `install` 一次补上。
- 注册表根目录会出现 `.skills-sources.toml`、`.skills-sources.lock`（写入时短暂存在）、`.backups/` 与 `.tmp-install-*`；扫描注册表时跳过所有点开头的名字。
- 运行时依赖从只有 `smol-toml` 变为 `smol-toml` 与 `fflate`。
- 残留写锁的接管存在竞态，拿不到写锁时会同步等待最多 5 秒（桌面端主进程也会等），记在变更的“未覆盖的范围”里。

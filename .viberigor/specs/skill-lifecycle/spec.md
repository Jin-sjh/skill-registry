# skill-lifecycle Specification

## Purpose

把技能装入注册表并管理它的生命周期：从本地路径、ZIP、GitHub 仓库安装，检查并执行更新，卸载，导入已有视图。每个入库版本都记录来源与内容哈希，所有写入对注册表是原子的，删除与替换之前都先备份。

## Requirements

### Requirement: 生命周期命令默认预览
`install`、`update`、`uninstall`、`import` 不带 `--apply` 时 SHALL 只报告将发生的改动。此时注册表目录（含来源索引与备份目录）、全部 Agent 的配置与视图、投影文件 MUST 逐字节不变，注册表下 MUST NOT 出现任何新条目。带 `--apply` 才执行。命令 MUST NOT 交互式等待输入。

#### Scenario: 安装预览零写入
- **WHEN** 对一个 ZIP 来源运行 `skills install <文件>`，不带 `--apply`
- **THEN** 输出将入库的技能、版本与文件数，命令前后注册表、配置、视图的目录快照完全相同

#### Scenario: 卸载预览零写入
- **WHEN** 运行 `skills uninstall demo`，不带 `--apply`
- **THEN** 输出将删除的版本、备份位置、订阅它的场景与指向它的视图链接，任何文件都不变

### Requirement: 从本地路径、ZIP 与 GitHub 仓库安装
`install <来源>` SHALL 接受本地目录路径、ZIP 文件路径或 URL、`github:owner/repo[/子路径][@ref]` 与 `https://github.com/owner/repo[/tree/<ref>/<子路径>]`，在来源中查找含 `SKILL.md` 的目录（找到后不再查找它的子目录），并放入 `<注册表>/<名>/<版本>/`。GitHub 只支持公开仓库，MUST NOT 读取令牌；未指定 ref 时取仓库默认分支。

#### Scenario: 本地路径
- **WHEN** 对一个含 `SKILL.md`（name 为 demo、version 为 1.0.0）的本地目录运行 `skills install <路径> --apply`
- **THEN** 注册表出现 `demo/1.0.0/`，内容与来源一致

#### Scenario: GitHub 仓库的子路径
- **WHEN** 对 `github:owner/repo/skills/demo@main` 运行 `--apply`，下载由测试的本地服务提供
- **THEN** 只有 `skills/demo` 下的技能入库，来源记录为 github、`owner/repo`、`main`、`skills/demo`

#### Scenario: 技能目录内的嵌套 SKILL.md
- **WHEN** 来源的技能目录下还有一个子目录也含 `SKILL.md`
- **THEN** 只把外层目录作为一个技能，子目录作为它的内容一并入库

### Requirement: 来源含多个技能时须显式选择
来源中找到多个技能时，`install` 不带 `--skill <名>` 或 `--all` SHALL 列出全部技能且不执行；`--skill` 可重复，只安装点名的技能；`--all` 安装全部。点名的技能在来源中不存在时 SHALL 不执行并报告。

#### Scenario: 多个技能未选择
- **WHEN** 来源含 alpha 与 beta，运行 `skills install <来源> --apply`
- **THEN** 列出 alpha 与 beta，注册表不变

#### Scenario: 只装点名的技能
- **WHEN** 运行 `skills install <来源> --skill beta --apply`
- **THEN** 只有 beta 入库

### Requirement: 技能名与版本校验
技能名 SHALL 取 `SKILL.md` frontmatter 的 `name`，缺省用目录名，只允许字母、数字、`.`、`_`、`-`，且不能以点开头或结尾。版本 SHALL 取 frontmatter 的 `version`，须为 `数字.数字.数字`，可带 `-` 后缀，缺省为 `0.0.0`。frontmatter 无法解析、名字或版本不合法时 SHALL 拒绝该技能并说明原因，不写入任何内容。

#### Scenario: 名字不合法
- **WHEN** 来源技能的 frontmatter `name` 为 `../evil`
- **THEN** 拒绝安装并说明名字不合法，注册表不变

#### Scenario: 缺省版本
- **WHEN** 来源技能的 frontmatter 没有 `version`
- **THEN** 以 `0.0.0` 入库

### Requirement: 同名同版本已存在时不覆盖
目标版本目录已存在时，`install` SHALL 比较来源与已装版本的内容哈希：相同则报告“已存在，跳过”，不换入；若来源索引里没有该版本的记录，或记录的来源（类型、位置、ref、子路径）与本次不同，`--apply` SHALL 把记录改为本次的来源，使之后的 `update` 能跟踪它。不同则拒绝并提示使用 `update`。`install` MUST NOT 覆盖已有版本。

#### Scenario: 内容相同
- **WHEN** 对已经安装过的同一来源再次运行 `install --apply`
- **THEN** 报告“已存在，跳过”，注册表与来源索引都不变

#### Scenario: 内容相同、来源不同
- **WHEN** demo@1.0.0 是 `import` 导入的，再从一个内容相同的本地目录运行 `install --apply`
- **THEN** 报告“已存在，跳过”并说明已记录来源；版本目录不变，来源索引里 demo@1.0.0 的来源改为该本地目录，`update` 检查它而不再显示“来源未记录”

#### Scenario: 内容不同
- **WHEN** 来源的 demo@1.0.0 与注册表里的 demo@1.0.0 内容不同
- **THEN** 拒绝并提示用 `skills update demo`，注册表里原有的 demo@1.0.0 不变

### Requirement: 写入注册表是原子的
安装与更新 SHALL 先在注册表根目录下的临时目录准备内容，校验通过后再改名换入。任一步失败时 SHALL 删除本次已换入的版本目录与临时目录，来源索引不写，注册表回到命令前的状态。目录改名因被占用失败时 SHALL 整体中止并回滚，提示关闭占用的程序后重试，MUST NOT 改为复制。带 `--apply` 执行的安装与更新 SHALL 在开始时清理最后修改早于 1 小时的安装临时目录，较新的不动；预览 MUST NOT 清理。

#### Scenario: 中途失败回滚
- **WHEN** 安装两个技能，第二个换入时出错
- **THEN** 第一个已换入的版本目录被删除，注册表与来源索引都与命令前相同，没有临时目录残留

#### Scenario: 目录被占用
- **WHEN** Windows 上目标位置的目录有打开的文件句柄，改名失败
- **THEN** 命令中止并提示关闭占用的程序，注册表不变

#### Scenario: 残留清理不误删
- **WHEN** 注册表下有一个两小时前的安装临时目录和一个刚创建的安装临时目录
- **THEN** 下一次带 `--apply` 的安装或更新只清理两小时前的那一个

#### Scenario: 预览不清理残留
- **WHEN** 注册表下有一个两小时前的安装临时目录，运行不带 `--apply` 的 `install` 或 `update`
- **THEN** 该目录仍在，注册表与命令前逐字节相同

### Requirement: 来源内容的路径安全
安装 SHALL 拒绝以下 ZIP 条目：绝对路径、盘符、含 `..` 段（正斜杠与反斜杠都检查）、符号链接条目；Windows 上另外拒绝含 `:`、保留设备名（含带扩展名的形式）、以点或空格结尾、与另一条目只有大小写不同的名字。本地来源含符号链接或 junction 时 SHALL 拒绝并列出这些条目，不跟随、不复制。`.git/` 目录 SHALL 被跳过。被拒绝时不写入任何内容。

#### Scenario: 路径穿越
- **WHEN** ZIP 内有条目 `a/../../outside.txt`
- **THEN** 拒绝安装，临时目录之外没有新文件，注册表不变

#### Scenario: 本地来源含链接
- **WHEN** 本地来源目录里有一个符号链接
- **THEN** 拒绝安装并列出该条目

### Requirement: 来源内容的大小限制
解压 SHALL 按实际解出的字节计数，MUST NOT 信任条目头声明的大小；条目数超过 5,000、解压总量超过 200 MB 或单个文件超过 50 MB 时 SHALL 立即中止并清理。下载 SHALL 在 60 秒超时或响应体超过 200 MB 时中止。

#### Scenario: 压缩炸弹
- **WHEN** ZIP 内一个条目声明大小为 1 KB，实际解出超过 50 MB
- **THEN** 解压中止，临时目录被清理，注册表不变

#### Scenario: 下载过大
- **WHEN** 测试服务返回超过 200 MB 的响应体
- **THEN** 下载中止，报告原因，不写入任何文件

### Requirement: 预览列出可执行脚本
`install` 与 `update` 的预览 SHALL 列出将入库技能中的可执行脚本（扩展名为 `.sh`、`.ps1`、`.py`、`.js`、`.mjs`、`.cmd`、`.bat`，或带可执行位的文件），并提醒这些内容会被 Agent 读取或执行。系统不做内容审查。

#### Scenario: 含脚本的技能
- **WHEN** 预览安装一个含 `scripts/run.sh` 的技能
- **THEN** 预览列出 `scripts/run.sh` 并给出提醒

### Requirement: 记录每个版本的来源与内容哈希
每个经 `install`、`update`、`import` 入库的版本 SHALL 在注册表根目录的来源索引里有一条记录：来源类型（github、zip、local、import）、位置、ref（仅 GitHub）、子路径、内容哈希、安装时间。内容哈希 MUST 与文件系统的遍历顺序无关，并包含相对路径，使文件改名也会改变哈希。来源记录 MUST NOT 放进版本目录，版本目录的内容与 `.skills.lock` 的哈希不因记录而改变。

#### Scenario: 遍历顺序无关
- **WHEN** 两个目录的文件与内容相同，只是创建顺序不同
- **THEN** 两者的内容哈希相同

#### Scenario: 改名可检出
- **WHEN** 只把技能里的一个文件改名，内容不变
- **THEN** 内容哈希改变

#### Scenario: 版本目录不含记录
- **WHEN** 安装 demo@1.0.0 后计算该版本目录的锁哈希
- **THEN** 与来源目录的锁哈希相同

### Requirement: 来源索引的完整性
来源索引无法解析时，读取它的命令 SHALL 抛出错误码为 `REGISTRY_INDEX_CORRUPT` 的 `SdkError`，MUST NOT 当作“没有记录”。并发写入索引 SHALL 互斥：拿不到写锁时最多等待 5 秒，超时报错且不写入；超过 10 分钟的锁文件视为残留，可以接管。索引写入 SHALL 用临时文件加改名，不留下写了一半的文件。

#### Scenario: 索引损坏
- **WHEN** 来源索引内容无法解析，运行 `skills update --json`
- **THEN** 输出 `ok` 为 false，`error.code` 为 `REGISTRY_INDEX_CORRUPT`，退出码为 1

#### Scenario: 并发写入
- **WHEN** 两个进程同时各安装一个不同的技能
- **THEN** 两条来源记录都在索引里

### Requirement: 检查更新
`update [<名>]` 不带 `--apply` SHALL 对有来源记录的技能，按来源（类型、位置、ref、子路径相同）分组、每组取最新安装的一条，重新读取来源并报告：有更新（同版本内容变化）、有新版本 `<版本>`、无变化、来源不可达（附原因）、来源未记录、ZIP 来源请重新 install。系统 MUST NOT 自动更新。

#### Scenario: 本地来源内容变化
- **WHEN** 从本地路径安装 demo@1.0.0 后修改了来源目录里的一个文件，运行 `skills update`
- **THEN** demo 报告为“有更新（同版本内容变化）”，注册表不变

#### Scenario: 来源未记录
- **WHEN** 注册表里有一个旧的、没有来源记录的版本
- **THEN** 报告“来源未记录，请重新 install”

#### Scenario: 来源不可达
- **WHEN** 来源仓库不存在或网络失败
- **THEN** 报告“来源不可达”与原因，任何文件都不变

### Requirement: 执行更新
`update <名> --apply` SHALL 只对点名的技能执行；不点名带 `--apply` 时 SHALL 拒绝并提示逐个点名。来源是新版本时 SHALL 作为新版本入库，旧版本保留。同版本内容变化时 SHALL 先把旧版本目录与它的来源记录移入更新备份，再换入新内容并更新来源记录；换入或写索引失败时 SHALL 把旧目录移回，索引不变。

#### Scenario: 新版本并存
- **WHEN** 来源从 1.0.0 升到 1.1.0，运行 `skills update demo --apply`
- **THEN** 注册表同时有 demo/1.0.0 与 demo/1.1.0

#### Scenario: 同版本替换可恢复
- **WHEN** 同版本内容变化后执行更新
- **THEN** 注册表里是新内容，旧内容出现在 `restore` 的列表中

#### Scenario: 替换失败回滚
- **WHEN** 新内容换入时出错
- **THEN** 旧版本目录回到原位，内容与来源索引都与更新前相同

### Requirement: 卸载必须点名版本
`uninstall <名>[@版本]` SHALL 只在目标唯一时执行：注册表里该技能只有一个版本时可省略版本；有多个版本而未写版本时 SHALL 列出版本且不执行；同一 `名@版本` 对应多个目录时 SHALL 列出这些目录且不执行；技能不存在时返回“不存在”的结果。定位 SHALL 以注册表扫描得到的实际目录为准。

#### Scenario: 多版本未点名
- **WHEN** 注册表有 demo 1.0.0 与 1.1.0，运行 `skills uninstall demo --apply`
- **THEN** 列出两个版本，注册表不变

#### Scenario: 单版本省略版本号
- **WHEN** 注册表只有 demo 1.0.0，运行 `skills uninstall demo --apply`
- **THEN** demo/1.0.0 被卸载

### Requirement: 卸载前检查全部 Agent 的订阅
卸载 SHALL 检查所有配置存在、且与当前 Agent 共用同一注册表的 Agent 的全部场景（共享定义套用各 Agent 的覆盖），以及当前项目的 `.skills.toml`，找出会选中该版本的场景。空的技能订阅不选中任何版本。被任何一处订阅时，不带 `--force` SHALL 拒绝执行并列出这些 Agent 与场景。预览 SHALL 说明其他项目的 `.skills.toml` 无法检查。Agent 名按别名与大小写归一化。

#### Scenario: 被另一个 Agent 订阅
- **WHEN** 当前 Agent 为 claude-code，codex 与它共用注册表且 codex 对某个场景的覆盖订阅了 demo@1.0.0，运行 `skills uninstall demo@1.0.0 --apply`
- **THEN** 拒绝执行，列出 codex 与该场景

#### Scenario: 强制卸载
- **WHEN** 同上，加 `--force`
- **THEN** 执行卸载

#### Scenario: 空订阅不算订阅
- **WHEN** 宽松模式下某场景的订阅为空，demo@1.0.0 没有被其他场景订阅
- **THEN** 卸载不被拒绝

### Requirement: 卸载时清理指向该版本的链接
`uninstall --apply` SHALL 在上述 Agent 的全局视图与当前项目视图中找出链接目标正是该版本目录的条目，先备份含这些条目的视图，再只删除链接本身，MUST NOT 删除链接目标的内容。视图里的同名副本 SHALL 保持不动，只在结果中报告。

#### Scenario: 卸载后不留悬空链接
- **WHEN** claude-code 的视图里 demo 是指向 demo/1.0.0 的链接，强制卸载 demo@1.0.0
- **THEN** 视图里不再有 demo 条目，且该视图的备份出现在 `restore` 列表中

#### Scenario: 副本不动
- **WHEN** codex 的视图里 demo 是副本
- **THEN** 该副本保留，结果中报告它

### Requirement: 卸载前备份
`uninstall --apply` SHALL 把版本目录整体移入注册表的卸载备份，并在同一备份里另存它的来源记录（没有记录时不存）；备份 MUST 能被 `restore` 列出与恢复。任何自动流程 MUST NOT 删除注册表里的技能版本。

#### Scenario: 备份出现在列表
- **WHEN** 卸载 demo@1.0.0
- **THEN** 注册表里没有 demo/1.0.0，`skills restore` 列出一条该版本的卸载备份

### Requirement: 导入已有视图
`import` SHALL 把当前 Agent 全局视图里的技能复制进注册表（目标版本已存在则跳过），把各 Agent 旧的专属注册表并入共享注册表，并把导入的技能名加入 `general` 场景（已在其中的不重复加入）；共享场景文件不存在时 SHALL 先创建只含 `general` 的场景配置。`import --project` SHALL 改为导入当前项目视图，并在 `.skills.toml` 不存在时按导入结果创建；没有项目根时返回相应的业务失败。原视图 MUST 保持不变；导入的版本来源记为 `import`。

#### Scenario: 导入不动原视图
- **WHEN** 视图里有两个技能，运行 `skills import --apply`
- **THEN** 两个技能进入注册表，视图目录内容与命令前相同

#### Scenario: 已存在的版本跳过
- **WHEN** 注册表里已有视图中某技能的同一版本
- **THEN** 该技能跳过，注册表原内容不变

#### Scenario: 导入的技能可见
- **WHEN** 视图里有 a、b，运行 `skills import --apply`
- **THEN** `general` 的订阅包含 a 与 b

### Requirement: init 只做首次引导
`init` SHALL 在共享场景配置不存在时创建只含 `general` 场景的配置（已存在则跳过并说明），列出检测到的 Agent，并提示用 `skills import` 导入已有技能。`init` MUST NOT 把任何技能复制进注册表。`init --apply` 与 `init --project` 仍被接受，分别提示改用 `import --apply`、`import --project`，不执行导入。

#### Scenario: init 不吸入技能
- **WHEN** 视图里有技能，运行 `skills init --apply`
- **THEN** 输出提示改用 `skills import --apply`，注册表里没有新技能

#### Scenario: 已有旧配置
- **WHEN** 存在未迁移的旧 Agent 配置，运行 `skills init`
- **THEN** 先迁移旧配置，再报告共享场景配置已存在

### Requirement: 桌面端的 init 接口保持不变
桌面端的 `init` 接口 SHALL 保持方法名、参数与返回结构不变，其行为等同 `import`（含 `--project` 时创建 `.skills.toml`）。

#### Scenario: 桌面端特征测试
- **WHEN** 运行桌面端接口的特征测试，不修改测试
- **THEN** `init` 的预览与执行结果与改动前相同

### Requirement: 安装后提示订阅
`install --apply` MUST NOT 修改任何场景的订阅；结果 SHALL 对每个新入库的技能提示 `skills add <名>`。

#### Scenario: 安装不订阅
- **WHEN** 运行 `skills install ./demo --apply`
- **THEN** 注册表有 demo，所有场景的订阅不变，结果提示 `skills add demo`

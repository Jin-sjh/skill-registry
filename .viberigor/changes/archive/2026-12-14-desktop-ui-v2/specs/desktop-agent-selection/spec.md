# Spec Delta

## REMOVED Requirements

### Requirement: 在界面中选择并记住 Agent
**Reason**: 场景切换改为作用于全部检测到的 Agent，不再需要“选择一个 Agent 并重启”；`setAgent` 接口与重启流程随之移除。
**Migration**: 以工作台页每个 Agent 一行的状态展示代替（见 `desktop-workbench`）。已存在的“记住的选择”文件不删除，仍按“启动时确定 Agent 的取值顺序”被读取。

### Requirement: 概览页的 Agent 区块
**Reason**: 概览页并入工作台，Agent 下拉与“切换并重启”按钮取消。
**Migration**: 工作台页逐个 Agent 显示检测状态与投影状态（见 `desktop-workbench`）。

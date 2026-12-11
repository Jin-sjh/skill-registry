// Agent 检测、启动取值与记住的选择：实现与桌面端启动状态都在 src/agents/resolve.ts（叶子模块，见其顶部的硬约束）。
// 本文件只保留原导出路径。

export {
  DEFAULT_AGENT,
  explicitAgent,
  getChoiceFile,
  getStartupResolution,
  isInstalled,
  listAgents,
  orderedProfiles,
  readChoice,
  resolveStartupAgent,
  setChoiceFile,
  setStartupResolution,
  writeChoice,
} from '../agents/resolve.js';
export type { AgentEntry, AgentSource, DetectDeps, ResolveOptions, StartupResolution } from '../agents/resolve.js';

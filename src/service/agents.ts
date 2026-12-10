// Agent 检测、启动取值与记住的选择：实现已移到 src/agents/resolve.ts（叶子模块，见其顶部的硬约束）。
// 本文件保留原导出路径，并持有桌面端用的单例状态（由 main.ts 在启动时设置，api.ts 读取）。

export {
  DEFAULT_AGENT,
  explicitAgent,
  isInstalled,
  listAgents,
  orderedProfiles,
  readChoice,
  resolveStartupAgent,
  writeChoice,
} from '../agents/resolve.js';
export type { AgentEntry, AgentSource, DetectDeps, ResolveOptions, StartupResolution } from '../agents/resolve.js';
import type { StartupResolution } from '../agents/resolve.js';

// 单例状态：由 main.ts 在启动时设置，api.ts 读取。
let startupResolution: StartupResolution | undefined;
let choiceFilePath: string | undefined;

export function setStartupResolution(res: StartupResolution | undefined): void {
  startupResolution = res;
}
export function getStartupResolution(): StartupResolution | undefined {
  return startupResolution;
}
export function setChoiceFile(path: string | undefined): void {
  choiceFilePath = path;
}
export function getChoiceFile(): string | undefined {
  return choiceFilePath;
}

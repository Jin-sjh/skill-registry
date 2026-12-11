// 链接状态查询的服务层：按当前场景解析技能集，与对应视图逐条比对。
import { projectLockPath } from '../config.js';
import { linkStatus } from '../linking/status.js';
import { readLockedNames } from '../lock.js';
import type { LinkStatusEntry } from '../linking/status.js';
import type { AgentContext } from '../sdk/context.js';
import { computeContext, projectViewOf, readConfig } from './context.js';

export interface LinksStatusResult {
  scope: 'global' | 'project';
  viewDir?: string; // 项目范围但没有项目根时为空
  entries: LinkStatusEntry[];
  errors: string[]; // 解析失败（严格模式等）时非空，entries 为空
}

export function linksStatus(ctx: AgentContext, scope: 'global' | 'project' = 'global'): LinksStatusResult {
  const root = ctx.projectRoot;
  if (scope === 'project' && !root) return { scope, entries: [], errors: [] };
  const viewDir = scope === 'project' && root ? projectViewOf(ctx, root) : ctx.paths.viewDir;
  const context = computeContext(ctx, readConfig(ctx));
  if (context.errors.length) return { scope, viewDir, entries: [], errors: context.errors };
  const skills = scope === 'project' ? context.projectSkills : context.globalSkills;
  const lockPath = scope === 'project' && root ? projectLockPath(root) : ctx.paths.lockFile;
  return {
    scope,
    viewDir,
    entries: linkStatus(skills, viewDir, ctx.paths.skillMarker, readLockedNames(lockPath)),
    errors: [],
  };
}

// 链接状态查询的服务层：按当前场景解析技能集，与对应视图逐条比对。
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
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
  unmanaged: string[]; // 视图里有、带 SKILL.md、但不在当前场景里的技能目录名（未纳管，需要导入或移除）
}

export function linksStatus(ctx: AgentContext, scope: 'global' | 'project' = 'global'): LinksStatusResult {
  const root = ctx.projectRoot;
  if (scope === 'project' && !root) return { scope, entries: [], errors: [], unmanaged: [] };
  const viewDir = scope === 'project' && root ? projectViewOf(ctx, root) : ctx.paths.viewDir;
  const context = computeContext(ctx, readConfig(ctx));
  if (context.errors.length) return { scope, viewDir, entries: [], errors: context.errors, unmanaged: [] };
  const skills = scope === 'project' ? context.projectSkills : context.globalSkills;
  const lockPath = scope === 'project' && root ? projectLockPath(root) : ctx.paths.lockFile;
  const wanted = new Set(skills.map((x) => x.name));
  return {
    scope,
    viewDir,
    entries: linkStatus(skills, viewDir, ctx.paths.skillMarker, readLockedNames(lockPath)),
    errors: [],
    unmanaged: unmanagedIn(viewDir, ctx.paths.skillMarker, wanted),
  };
}

// 视图是否已与当前场景一致：每个期望条目都是链接或与注册表相同的副本，且 lock 里没有已不再选中的残留条目。
// 一致时同步没有实际改动，调用方可以跳过同步与备份（同步要整份备份并复制，技能多时很慢）。
export function viewInSync(ctx: AgentContext): boolean {
  const st = linksStatus(ctx, 'global');
  if (st.errors.length) return false;
  if (!st.entries.every((e) => e.state === 'link' || e.state === 'copy')) return false;
  const wanted = new Set(st.entries.map((e) => e.name));
  for (const n of readLockedNames(ctx.paths.lockFile) ?? []) if (!wanted.has(n)) return false;
  return true;
}

// 视图目录里带技能标记文件、却不在期望集合里的目录名（按名字排序）。视图不存在或读不了时为空。
function unmanagedIn(viewDir: string, marker: string, wanted: Set<string>): string[] {
  if (!existsSync(viewDir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(viewDir)) {
    if (wanted.has(name)) continue;
    const dir = join(viewDir, name);
    try {
      if (statSync(dir).isDirectory() && existsSync(join(dir, marker))) out.push(name);
    } catch {
      /* 读不了的条目不列 */
    }
  }
  return out.sort();
}

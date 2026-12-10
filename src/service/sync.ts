// 视图同步的共享服务（D5–D8）。服务层只返回数据，不输出文字；
// 入口（CLI 与桌面端）负责渲染。写入顺序与原 runSync / runSyncApi 保持一致：
// 配置只读 → 全局视图（备份、物化）→ 全局锁 → 项目视图（备份、物化）→ 项目锁。
import { AGENT_PROFILE } from '../agent.js';
import { projectLockPath } from '../config.js';
// 迁移期：C3 改为接收 AgentContext 后不再引用兼容层
import {
  backupView,
  loadConfig,
  LOCK_PATH,
  materialize,
  projectViewDir,
  restoreView,
  VIEW_DIR,
  writeLock,
} from '../legacy/compat.js';
import type { ResolvedSkill } from '../types.js';
import { computeContext, hasProjectConfig, lockEntries } from './context.js';

export interface SyncOptions {
  prune: boolean;
  dryRun: boolean;
  globalOnly?: boolean;
  projectOnly?: boolean;
  restore?: string;
}

export interface SyncContext {
  root?: string; // 项目根由调用方显式传入，服务层不从 cwd 推断
}

// 日志条目：普通文字，或 [标签, 值]。后者对应 console.log(标签, 值) 的两参数形式，
// 让 CLI 输出与原先逐字节一致（路径中的 % 不会被当作格式符）。
export type LogEntry = string | [string, string];

export interface SyncResult {
  restore?: { lines: string[]; from: string };
  missingProjectConfig: boolean;
  blocked: boolean;
  warnings: string[];
  errors: string[];
  logs: LogEntry[];
  summary?: { scene: string; globalCount?: number; projectCount?: number; dryRun: boolean };
}

function viewLogs(
  skills: ResolvedSkill[],
  viewDir: string,
  link: 'symlink' | 'copy',
  prune: boolean,
  dryRun: boolean,
  label: string,
): LogEntry[] {
  const logs: LogEntry[] = [];
  if (!dryRun) {
    const backup = backupView(viewDir);
    if (backup) logs.push([`已备份${label}视图 ->`, backup]);
  }
  for (const action of materialize(skills, link, prune, dryRun, viewDir, AGENT_PROFILE.skillMarker, AGENT_PROFILE.linkStyle)) {
    logs.push(action);
  }
  return logs;
}

export function syncScene(opts: SyncOptions, ctx: SyncContext = {}): SyncResult {
  const root = ctx.root;
  const result: SyncResult = { missingProjectConfig: false, blocked: false, warnings: [], errors: [], logs: [] };

  if (opts.restore) {
    const target = opts.projectOnly && root ? projectViewDir(root) : VIEW_DIR;
    result.restore = { lines: restoreView(opts.restore, target), from: opts.restore };
    return result;
  }

  const cfg = loadConfig();
  const shouldGlobal = !opts.projectOnly;
  const shouldProject = !opts.globalOnly && hasProjectConfig(root);

  if (opts.projectOnly && !hasProjectConfig(root)) {
    result.missingProjectConfig = true;
    return result;
  }

  const context = computeContext(cfg, root);
  result.warnings.push(...context.warnings);
  if (context.errors.length) {
    result.errors.push(...context.errors);
    result.blocked = true;
    return result;
  }

  if (shouldGlobal) {
    result.logs.push(...viewLogs(context.globalSkills, VIEW_DIR, cfg.link, opts.prune, opts.dryRun, '全局'));
    if (!opts.dryRun) {
      writeLock(lockEntries(context.globalSkills, cfg.active_scene), cfg.active_scene, cfg.mode, LOCK_PATH, 'global');
    }
  }

  if (shouldProject && root) {
    result.logs.push(...viewLogs(context.projectSkills, projectViewDir(root), cfg.link, opts.prune, opts.dryRun, '项目'));
    if (!opts.dryRun) {
      writeLock(
        lockEntries(context.projectSkills, cfg.active_scene),
        cfg.active_scene,
        cfg.mode,
        projectLockPath(root),
        'project',
        root,
      );
    }
  }

  result.summary = {
    scene: cfg.active_scene,
    globalCount: shouldGlobal ? context.globalSkills.length : undefined,
    projectCount: shouldProject ? context.projectSkills.length : undefined,
    dryRun: opts.dryRun,
  };
  return result;
}

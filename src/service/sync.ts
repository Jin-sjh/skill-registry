// 视图同步的共享服务（D5–D8）。服务层只返回数据，不输出文字；
// 入口（CLI 与桌面端）负责渲染。写入顺序与原 runSync / runSyncApi 保持一致：
// 配置只读 → 全局视图（备份、物化）→ 全局锁 → 项目视图（备份、物化）→ 项目锁。
// 从 C3 起接收 AgentContext：路径来自 ctx.paths，项目根来自 ctx.projectRoot。
import { pruneBackups } from '../backups/retention.js';
import { projectLockPath } from '../config.js';
import { readLockedNames, writeLock } from '../lock.js';
import { autoOrderFor } from '../linking/strategy.js';
import { backupView, materialize, restoreView } from '../materialize.js';
import type { LinkKind } from '../adapters/schema.js';
import type { LinkMode } from '../types.js';
import type { AgentContext } from '../sdk/context.js';
import type { ResolvedSkill } from '../types.js';
import { computeContext, hasProjectConfig, lockEntries, projectViewOf, readConfig } from './context.js';

export interface SyncOptions {
  prune: boolean;
  dryRun: boolean;
  globalOnly?: boolean;
  projectOnly?: boolean;
  restore?: string;
  // scene-model（任务 4.4）：按锁收窄——只移除视图 .skills.lock 记录过、且不在解析结果里的条目（use 的缺省）
  narrow?: boolean;
  // 项目锁只有一份（各 Agent 共用）：多 Agent 逐个同步时，由调用方在循环前读一次，避免后面的 Agent 看到前面已改写的锁而收窄失效
  projectLockedNames?: Set<string>;
  // 按这个场景计算（use --dry-run 时配置里的当前场景尚未改写）
  scene?: string;
  // 按这个项目固定计算（见 computeContext）；设置时即使 .skills.toml 尚不存在也同步项目视图
  pin?: string | null;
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
  ctx: AgentContext,
  skills: ResolvedSkill[],
  viewDir: string,
  link: LinkMode,
  prune: boolean,
  dryRun: boolean,
  label: string,
  narrowTo?: Set<string>,
): LogEntry[] {
  const logs: LogEntry[] = [];
  if (!dryRun) {
    const backup = backupView(viewDir);
    if (backup) logs.push([`已备份${label}视图 ->`, backup]);
  }
  const autoOrder = autoOrderFor(ctx.adapter, ctx.platform);
  for (const action of materialize(skills, link, prune, dryRun, viewDir, ctx.paths.skillMarker, ctx.profile.linkStyle, {
    autoOrder,
    narrowTo,
  })) {
    logs.push(action);
  }
  return logs;
}

// 恢复时按当前策略重建链接：copy → 复制；symlink → symlink、复制；auto → 适配描述的顺序。
// 配置无法读取时按默认 symlink（恢复本身不依赖配置，改动前配置损坏也能恢复）。
export function relinkOrder(ctx: AgentContext): LinkKind[] {
  let link: LinkMode = 'symlink';
  try {
    link = readConfig(ctx).link;
  } catch {
    link = 'symlink';
  }
  if (link === 'copy') return ['copy'];
  if (link === 'auto') return autoOrderFor(ctx.adapter, ctx.platform);
  return ['symlink', 'copy'];
}

export function syncScene(ctx: AgentContext, opts: SyncOptions): SyncResult {
  const root = ctx.projectRoot;
  const result: SyncResult = { missingProjectConfig: false, blocked: false, warnings: [], errors: [], logs: [] };

  if (opts.restore) {
    const target = opts.projectOnly && root ? projectViewOf(ctx, root) : ctx.paths.viewDir;
    result.restore = { lines: restoreView(opts.restore, target, relinkOrder(ctx)), from: opts.restore };
    pruneBackups(ctx, { protect: [opts.restore] });
    return result;
  }

  const cfg = readConfig(ctx);
  if (opts.scene) cfg.active_scene = opts.scene;
  const narrowOf = (lockPath: string): Set<string> | undefined => (opts.narrow ? (readLockedNames(lockPath) ?? new Set()) : undefined);
  const shouldGlobal = !opts.projectOnly;
  const projectKnown = hasProjectConfig(root) || (opts.pin !== undefined && Boolean(root));
  const shouldProject = !opts.globalOnly && projectKnown;

  if (opts.projectOnly && !projectKnown) {
    result.missingProjectConfig = true;
    return result;
  }

  const context = computeContext(ctx, cfg, { pin: opts.pin });
  result.warnings.push(...context.warnings);
  if (context.errors.length) {
    result.errors.push(...context.errors);
    result.blocked = true;
    return result;
  }

  if (shouldGlobal) {
    result.logs.push(...viewLogs(ctx, context.globalSkills, ctx.paths.viewDir, cfg.link, opts.prune, opts.dryRun, '全局', narrowOf(ctx.paths.lockFile)));
    if (!opts.dryRun) {
      writeLock(lockEntries(context.globalSkills, cfg.active_scene), cfg.active_scene, cfg.mode, ctx.paths.lockFile, 'global');
    }
  }

  if (shouldProject && root) {
    result.logs.push(...viewLogs(ctx, context.projectSkills, projectViewOf(ctx, root), cfg.link, opts.prune, opts.dryRun, '项目', (opts.projectLockedNames && opts.narrow ? opts.projectLockedNames : narrowOf(projectLockPath(root)))));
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

  if (!opts.dryRun) pruneBackups(ctx);
  result.summary = {
    scene: cfg.active_scene,
    globalCount: shouldGlobal ? context.globalSkills.length : undefined,
    projectCount: shouldProject ? context.projectSkills.length : undefined,
    dryRun: opts.dryRun,
  };
  return result;
}

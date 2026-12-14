// migrate 命令与回退（scene-model design D3，任务 3.5）。默认只预览，--apply 才写入。
import { copyFileSync, existsSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { AgentContext } from '../sdk/context.js';
import { applyMigration, needsMigration, recoverMigration, stampOf, StaleMigrationInput } from '../scenes/migrate-apply.js';
import type { MigrationLog } from '../scenes/migrate-apply.js';
import { collectMigrationInput, prepareMigration } from '../scenes/migrate.js';
import type { LockRewrite, MigrationInput, MigrationBlocker, MigrationPlan, MigrationReport } from '../scenes/migrate.js';
import { withWorkbenchLock } from '../scenes/store.js';
import { workbenchPath } from '../scenes/workbench.js';

export interface MigrateOptions {
  apply?: boolean;
  skipAgents?: string[];
  renames?: Record<string, string>;
  now?: Date;
}

export type MigrateResult =
  | { status: 'nothing' }
  | { status: 'blocked'; reasons: MigrationBlocker[] }
  | {
      status: 'preview' | 'migrated';
      agents: Array<{ agent: string; path: string; created: boolean }>;
      scenes: string[];
      skipped: string[];
      lockRewrites: LockRewrite[];
      report: MigrationReport;
    };

function summary(plan: MigrationPlan, status: 'preview' | 'migrated'): MigrateResult {
  return {
    status,
    agents: plan.agents.map((a) => ({ agent: a.agent, path: a.path, created: a.created })),
    scenes: Object.keys(plan.workbench.scenes),
    skipped: plan.workbench.skippedAgents,
    lockRewrites: plan.lockRewrites,
    report: plan.report,
  };
}

export function migrateRun(ctx: AgentContext, opts: MigrateOptions = {}): MigrateResult {
  recoverMigration(ctx.home);
  const input = collectMigrationInput({ home: ctx.home, env: ctx.env, platform: ctx.platform, projectRoot: ctx.projectRoot });
  const newlySkipped = (opts.skipAgents ?? []).filter((a) => !(input.existing?.skippedAgents ?? []).includes(a));
  if (!needsMigration(input) && !input.blockers.length && !newlySkipped.length) return { status: 'nothing' };
  const plan = prepareMigration(input, { skipAgents: opts.skipAgents, renames: opts.renames });
  if ('blocked' in plan) return { status: 'blocked', reasons: plan.reasons };
  if (!opts.apply) return summary(plan, 'preview');
  const collect = (): MigrationInput => collectMigrationInput({ home: ctx.home, env: ctx.env, platform: ctx.platform, projectRoot: ctx.projectRoot });
  try {
    applyMigration({ home: ctx.home, input, plan, now: opts.now, recollect: collect });
  } catch (e) {
    if (!(e instanceof StaleMigrationInput)) throw e;
    // 别的进程在计算之后改了配置：整体重来一次（含已被别人迁移的情形）
    return migrateRun(ctx, opts);
  }
  return summary(plan, 'migrated');
}

// ---- 回退 ----

export type RollbackResult =
  | { status: 'nothing' }
  | {
      status: 'preview' | 'rolled-back';
      stamp: string; // 被回退的那次迁移
      restore: Array<{ path: string; backup: string }>;
      remove: string[]; // 迁移时新建的配置
      workbench: { from: string; to: string; restoredFrom?: string };
    };

const RECORD = /^workbench\.migration\.(.+)\.json$/;

function latestRecord(home: string): { path: string; log: MigrationLog } | undefined {
  const dir = dirname(workbenchPath(home));
  if (!existsSync(dir)) return undefined;
  const names = readdirSync(dir)
    .filter((n) => RECORD.test(n) && !n.endsWith('.rolled-back.json'))
    .sort();
  const last = names.at(-1);
  if (!last) return undefined;
  const path = join(dir, last);
  return { path, log: JSON.parse(readFileSync(path, 'utf8')) as MigrationLog };
}

// 按最近一次迁移的备份复原各文件；workbench.toml 改名保留（增量迁移时再放回迁移前的共享文件）；
// 删除迁移时新建的配置。迁移之后在新模型下的修改不会带回；视图与投影文件不受影响（需要时用 restore）。
export function migrateRollback(ctx: AgentContext, opts: { apply?: boolean; now?: Date } = {}): RollbackResult {
  recoverMigration(ctx.home);
  const rec = latestRecord(ctx.home);
  if (!rec) return { status: 'nothing' };
  const { log } = rec;
  const wb = log.workbench;
  const wbEntry = log.files.find((f) => f.path === wb);
  const plan = {
    stamp: log.stamp,
    restore: log.files.filter((f) => f.path !== wb && f.backup).map((f) => ({ path: f.path, backup: f.backup! })),
    remove: log.files.filter((f) => f.created).map((f) => f.path),
    workbench: { from: wb, to: `${wb}.rolled-back.${stampOf(opts.now ?? new Date())}`, ...(wbEntry?.backup ? { restoredFrom: wbEntry.backup } : {}) },
  };
  if (!opts.apply) return { status: 'preview', ...plan };
  withWorkbenchLock(wb, () => {
    for (const r of plan.restore) copyFileSync(r.backup, r.path);
    for (const p of plan.remove) rmSync(p, { force: true });
    if (existsSync(wb)) renameSync(wb, plan.workbench.to);
    if (plan.workbench.restoredFrom) copyFileSync(plan.workbench.restoredFrom, wb);
    renameSync(rec.path, rec.path.replace(/\.json$/, '.rolled-back.json'));
  });
  return { status: 'rolled-back', ...plan };
}

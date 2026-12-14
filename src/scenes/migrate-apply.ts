// 迁移写入、提交点与崩溃恢复（scene-model design D3“写入”，任务 3.3）。
//
// 顺序：持 workbench.lock → 再核对一次计划 → 写迁移日志并备份将被改写的文件 → 写 workbench.toml.pending
// → 写各 Agent 的 config.toml（schema 2）与改写后的 harness.lock → 提交（pending 改名为 workbench.toml）。
// 提交前任一步失败：按日志复原，文件逐字节回到迁移前，报 MIGRATION_FAILED。
// 进程在提交前被杀：下次启动时 recoverMigration 发现 pending，按日志复原。
// 提交后日志改名为迁移记录 workbench.migration.<时间戳>.json（回退 migrate --rollback 按它复原）。
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readProjectionLock, serializeProjectionLock } from '../lock.js';
import { SdkError } from '../sdk/errors.js';
import { serializeAgentConfigV2 } from './agent-config.js';
import { checkPlan } from './migrate.js';
import type { MigrationInput, MigrationPlan } from './migrate.js';
import { withWorkbenchLock } from './store.js';
import type { FileLockOptions } from '../fslock.js';
import { serializeWorkbench, workbenchPath } from './workbench.js';

// 可注入的文件操作（测试在第 N 步注入失败）。
export interface FsOps {
  exists(path: string): boolean;
  readFile(path: string): Buffer;
  writeFile(path: string, data: string | Uint8Array): void;
  copyFile(from: string, to: string): void;
  rename(from: string, to: string): void;
  rm(path: string): void;
  mkdir(path: string): void;
}

export const realFs: FsOps = {
  exists: (p) => existsSync(p),
  readFile: (p) => readFileSync(p),
  writeFile: (p, d) => writeFileSync(p, d),
  copyFile: (a, b) => copyFileSync(a, b),
  rename: (a, b) => renameSync(a, b),
  rm: (p) => rmSync(p, { force: true }),
  mkdir: (p) => void mkdirSync(p, { recursive: true }),
};

// 迁移日志与迁移记录的结构。
export interface MigrationLogEntry {
  path: string;
  backup?: string; // 迁移前存在的文件的备份
  created?: boolean; // 迁移新建的文件
}

export interface MigrationLog {
  version: 1;
  stamp: string;
  workbench: string;
  files: MigrationLogEntry[]; // 不含 workbench.toml 本身（它由 pending 提交；已有时在 files 里带备份）
}

export const migrationLogPath = (home: string): string => join(dirname(workbenchPath(home)), 'workbench.migration.json');
export const migrationRecordPath = (home: string, stamp: string): string => join(dirname(workbenchPath(home)), `workbench.migration.${stamp}.json`);
export const pendingPath = (home: string): string => `${workbenchPath(home)}.pending`;

export const stampOf = (d: Date): string => d.toISOString().replace(/[:.]/g, '-');

// 需要迁移：还有未迁移、也没有被 --skip-agent 排除的 Agent，或还没有共享文件（新用户首次写入时写出只有 general 的共享文件）。
export function needsMigration(input: MigrationInput): boolean {
  const skipped = new Set(input.existing?.skippedAgents ?? []);
  return input.agents.some((a) => !skipped.has(a.agent)) || !input.existing;
}

// 拿锁后重新采集到的输入与调用方计算计划时的不同：别的进程在这期间改了配置（例如已完成迁移），调用方应重新采集、重新计划。
export class StaleMigrationInput extends Error {}

export interface ApplyOptions {
  home: string;
  input: MigrationInput;
  plan: MigrationPlan;
  fs?: FsOps;
  now?: Date;
  lock?: FileLockOptions;
  beforeCommit?: () => void; // 测试钩子：提交之前调用
  recollect?: () => MigrationInput; // 给出时，拿锁后重新采集并与 input 比较，不同则抛 StaleMigrationInput
}

export function applyMigration(opts: ApplyOptions): MigrationPlan {
  const { home, input, plan } = opts;
  const fs = opts.fs ?? realFs;
  const wbPath = workbenchPath(home);
  return withWorkbenchLock(
    wbPath,
    () => {
      if (opts.recollect && JSON.stringify(opts.recollect()) !== JSON.stringify(input)) throw new StaleMigrationInput('迁移输入在计算之后发生了变化');
      const checked = checkPlan(input, plan);
      if ('blocked' in checked) {
        throw new SdkError('MIGRATION_BLOCKED', `迁移核对不通过，未写任何文件：\n${checked.reasons.map((r) => `  ${r.file}：${r.reason}`).join('\n')}`);
      }
      const stamp = stampOf(opts.now ?? new Date());
      const backupOf = (p: string): string => `${p}.pre-scene-model.${stamp}`;

      // 将被改写的文件
      const writes: Array<{ path: string; text: string }> = [];
      for (const a of plan.agents) writes.push({ path: a.path, text: serializeAgentConfigV2(a.config) });
      for (const l of plan.lockRewrites) {
        const lock = readProjectionLock(l.path);
        if (!lock) continue;
        const rename = (n: string): string => (n === l.from ? l.to : n);
        writes.push({
          path: l.path,
          text: serializeProjectionLock({ ...lock, harness: rename(lock.harness), targets: lock.targets.map((t) => ({ ...t, scene: rename(t.scene) })) }),
        });
      }
      const log: MigrationLog = { version: 1, stamp, workbench: wbPath, files: [] };
      for (const w of writes) log.files.push(fs.exists(w.path) ? { path: w.path, backup: backupOf(w.path) } : { path: w.path, created: true });
      if (fs.exists(wbPath)) log.files.push({ path: wbPath, backup: backupOf(wbPath) });

      const logPath = migrationLogPath(home);
      fs.mkdir(dirname(wbPath));
      let committed = false;
      try {
        // 第 2 步：备份与日志（日志先写，使复原能找到已做的备份）
        fs.writeFile(`${logPath}.tmp`, JSON.stringify(log, null, 2)); // 先写临时文件再改名：被杀时不会留下截断的日志
        fs.rename(`${logPath}.tmp`, logPath);
        // 备份先拷到 .part 再改名：备份文件一旦存在就是完整的，恢复时才能放心用它覆盖原文件
        for (const f of log.files) {
          if (!f.backup) continue;
          fs.copyFile(f.path, `${f.backup}.part`);
          fs.rename(`${f.backup}.part`, f.backup);
        }
        // 第 3 步
        fs.writeFile(pendingPath(home), serializeWorkbench(plan.workbench));
        // 第 4 步
        for (const w of writes) {
          fs.mkdir(dirname(w.path));
          fs.writeFile(w.path, w.text);
        }
        opts.beforeCommit?.();
        // 第 5 步：提交
        fs.rename(pendingPath(home), wbPath);
        committed = true;
      } catch (e) {
        restoreFromLog(home, log, fs);
        throw new SdkError('MIGRATION_FAILED', `迁移写入失败，已复原到迁移前：${e instanceof Error ? e.message : String(e)}`, { cause: e });
      }
      if (committed) {
        try {
          fs.rename(logPath, migrationRecordPath(home, stamp));
        } catch {
          // 已提交；日志留下时下次启动的 recoverMigration 会把它当作已提交处理
        }
      }
      return plan;
    },
    opts.lock,
  );
}

// 按日志复原：用备份覆盖已改写的文件，删除新建的文件、备份、pending 与日志。复原自身尽力而为，逐项继续。
function restoreFromLog(home: string, log: MigrationLog, fs: FsOps): void {
  const tryDo = (f: () => void): void => {
    try {
      f();
    } catch {
      /* 继续复原其余文件 */
    }
  };
  let failed = false; // 有文件没能复原时保留备份与日志，下次启动再试，不把唯一的完好副本删掉
  for (const f of log.files) {
    if (f.path === log.workbench) continue; // workbench.toml 只在提交时被替换，提交前未改动
    try {
      if (f.backup && fs.exists(f.backup)) fs.writeFile(f.path, fs.readFile(f.backup));
      else if (f.created) fs.rm(f.path);
    } catch {
      failed = true;
    }
  }
  tryDo(() => fs.rm(pendingPath(home)));
  if (failed) return;
  for (const f of log.files) if (f.backup) tryDo(() => fs.rm(f.backup!));
  for (const f of log.files) if (f.backup) tryDo(() => fs.rm(`${f.backup}.part`));
  tryDo(() => fs.rm(migrationLogPath(home)));
  tryDo(() => fs.rm(`${migrationLogPath(home)}.tmp`));
}

// 启动时的崩溃恢复：有 pending 说明提交前中断，按日志复原；没有 pending 而有日志说明已提交（或尚未改写任何文件），
// 把日志收为迁移记录。返回做了什么。
export function recoverMigration(home: string, fs: FsOps = realFs): 'none' | 'restored' | 'cleaned' {
  const logPath = migrationLogPath(home);
  const hasLog = fs.exists(logPath);
  const hasPending = fs.exists(pendingPath(home));
  if (!hasLog && !hasPending) return 'none';
  return withWorkbenchLock(workbenchPath(home), () => {
    if (!fs.exists(logPath)) {
      fs.rm(pendingPath(home));
      return 'cleaned';
    }
    let log: MigrationLog;
    try {
      log = JSON.parse(fs.readFile(logPath).toString('utf8')) as MigrationLog;
    } catch {
      // 日志不完整：日志总是在备份与改写之前写完，此时没有改动过任何文件，丢弃即可
      fs.rm(logPath);
      fs.rm(`${logPath}.tmp`);
      fs.rm(pendingPath(home));
      return 'cleaned';
    }
    if (fs.exists(pendingPath(home))) {
      restoreFromLog(home, log, fs);
      return 'restored';
    }
    // 没有 pending：要么已提交，要么还没写到 pending（此时只做了备份，配置未改）。
    // 增量迁移时共享文件原本就存在，用它的备份区分：内容仍与备份相同说明未提交。
    const wbEntry = log.files.find((f) => f.path === log.workbench && f.backup);
    // 备份阶段被中断（共享文件的备份是最后一个，还不存在）同样说明未提交
    const unchanged = wbEntry && (!fs.exists(wbEntry.backup!) || fs.readFile(wbEntry.backup!).equals(fs.readFile(log.workbench)));
    if (fs.exists(log.workbench) && !unchanged) {
      fs.rename(logPath, migrationRecordPath(home, log.stamp));
      return 'cleaned';
    }
    restoreFromLog(home, log, fs);
    return 'restored';
  });
}

// 备份的保留上限（registry-foundation design D8，规格 backup-restore“每个目标保留最近 20 份备份”“保留上限不删除仍在使用的备份”）。
// 每个目标（同一视图目录、同一投影文件、同一技能名的卸载或更新备份）只保留时间戳最新的 20 份。
// 在命令的全部写入完成之后调用。只删除 scanBackups 认出的条目（完全匹配命名、时间戳可解析）；
// 不删本次命令读取或创建的备份，也不删各 Agent 的 harness.lock 里记录的备份。
// 删除时链接与 junction 只删链接本身，不跟随进入注册表。
import { lstatSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { allAdapters } from '../adapters/load.js';
import { readHarnessLock } from '../lock.js';
import { buildContext } from '../sdk/context.js';
import type { AgentContext } from '../sdk/context.js';
import { scanBackups } from './scan.js';
import type { BackupEntry } from './scan.js';

export const KEEP_BACKUPS = 20;

// 删除一棵目录树：链接（含 junction）只删链接本身。
export function removeTree(path: string): void {
  const st = lstatSync(path);
  if (st.isSymbolicLink()) {
    try {
      unlinkSync(path);
    } catch {
      rmdirSync(path); // Windows 上目录 junction 有时只能按目录删
    }
    return;
  }
  if (st.isDirectory()) {
    for (const name of readdirSync(path)) removeTree(join(path, name));
    rmdirSync(path);
    return;
  }
  unlinkSync(path);
}

const norm = (p: string): string => resolve(p).toLowerCase();

// 各 Agent 的 harness.lock 里记录的 MCP 与模型备份路径。
function lockedBackups(ctx: AgentContext): string[] {
  const out: string[] = [];
  for (const a of allAdapters(ctx.home)) {
    const c = a.name === ctx.adapter.name ? ctx : buildContext({ agent: a.name, home: ctx.home, env: ctx.env, platform: ctx.platform });
    try {
      const lock = readHarnessLock(c.paths.harnessLockFile);
      if (lock?.mcpBackup) out.push(lock.mcpBackup);
      if (lock?.modelBackup) out.push(lock.modelBackup);
    } catch {
      // 锁损坏：无法知道它引用了哪份备份，下面整体跳过投影备份的清理
      out.push('*');
    }
  }
  return out;
}

const groupOf = (b: BackupEntry): string =>
  b.kind === 'uninstall' || b.kind === 'update' ? `${b.kind}:${b.name}` : `${b.kind}:${norm(b.restoreTo)}`;

// 返回被删除的备份路径。任何一步出错都不影响命令本身的结果（保留清理只是收尾）。
export function pruneBackups(ctx: AgentContext, opts: { protect?: Iterable<string | undefined>; keep?: number } = {}): string[] {
  const keep = opts.keep ?? KEEP_BACKUPS;
  let list: BackupEntry[];
  try {
    list = scanBackups(ctx);
  } catch {
    return [];
  }
  const locked = lockedBackups(ctx);
  const skipProjections = locked.includes('*');
  const protect = new Set([...(opts.protect ?? []), ...locked].filter((p): p is string => Boolean(p) && p !== '*').map(norm));
  const groups = new Map<string, BackupEntry[]>();
  for (const b of list) {
    const key = groupOf(b);
    groups.set(key, [...(groups.get(key) ?? []), b]);
  }
  const removed: string[] = [];
  for (const entries of groups.values()) {
    entries.sort((a, b) => (a.stamp < b.stamp ? 1 : a.stamp > b.stamp ? -1 : 0));
    for (const b of entries.slice(keep)) {
      if (protect.has(norm(b.path))) continue;
      if (skipProjections && (b.kind === 'mcp' || b.kind === 'model')) continue;
      try {
        removeTree(b.path);
        removed.push(b.path);
      } catch {
        // 删不掉（被占用等）：留到下次
      }
    }
  }
  return removed;
}

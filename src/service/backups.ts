// 统一的备份列出与恢复（registry-foundation design D8，规格 backup-restore）。
// 默认预览；apply 才恢复。恢复之前先备份当前内容，恢复本身也能撤销。
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pruneBackups } from '../backups/retention.js';
import { restoreFileBackup, restoreViewBackup, stampOf, viewBackupEntries } from '../backups/restore.js';
import { scanBackups } from '../backups/scan.js';
import type { BackupEntry } from '../backups/scan.js';
import { realFs } from '../linking/fs-ops.js';
import type { FsOps } from '../linking/fs-ops.js';
import { parseSourceRecord, readSources, serializeSourceRecord, updateSources } from '../registry/sources.js';
import type { SourceRecord } from '../registry/sources.js';
import { buildContext } from '../sdk/context.js';
import type { AgentContext } from '../sdk/context.js';
import { registryDirOf } from './context.js';
import { ioFailure, removeIfEmpty, writeBackupMeta } from './lifecycle.js';
import { relinkOrder } from './sync.js';

export interface BackupListEntry extends BackupEntry {
  index: number; // 当次列表的序号，从 1 开始；会随新备份变化，ID 不变
}

export type RestoreResult =
  | { status: 'not-found'; ref: string }
  | {
      status: 'preview';
      backup: BackupListEntry;
      target: string;
      targetExists: boolean;
      current?: string[]; // 视图：当前视图里的条目（将被替换）
      incoming?: string[]; // 视图：备份里的条目
    }
  | { status: 'conflict'; backup: BackupListEntry; target: string; message: string }
  | { status: 'ok'; backup: BackupListEntry; target: string; saved?: string; lines: string[] }
  | { status: 'failed'; backup: BackupListEntry; target: string; code: 'busy' | 'io'; message: string };

export function listBackups(ctx: AgentContext): BackupListEntry[] {
  return scanBackups(ctx).map((b, i) => ({ ...b, index: i + 1 }));
}

// 序号或 ID。
export function findBackup(ctx: AgentContext, ref: string): BackupListEntry | undefined {
  const list = listBackups(ctx);
  if (/^\d+$/.test(ref)) return list[Number(ref) - 1];
  return list.find((b) => b.id === ref);
}

const visible = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).filter((n) => !n.startsWith('.')).sort() : []);

// 视图备份按目标 Agent 自己的链接策略重建链接。
function contextFor(ctx: AgentContext, target: string): AgentContext {
  const agent = target.replace(/@(project|lock)$/, '');
  return agent === ctx.adapter.name ? ctx : buildContext({ agent, projectRoot: ctx.projectRoot, home: ctx.home, env: ctx.env, platform: ctx.platform });
}

function readRecord(path: string): SourceRecord | undefined {
  const file = join(path, 'source.toml');
  return existsSync(file) ? parseSourceRecord(readFileSync(file, 'utf8')) : undefined;
}

// 卸载备份：版本目录移回原位置，恢复来源记录；原位置已存在时拒绝。成功后备份目录不再保留（内容已移回）。
function restoreUninstall(b: BackupListEntry, registry: string, fs: FsOps): RestoreResult {
  const target = b.restoreTo;
  if (existsSync(target)) {
    return { status: 'conflict', backup: b, target, message: `${target} 已存在（之后又安装过同一版本）。先卸载它，或保留现状。` };
  }
  const record = readRecord(b.path);
  mkdirSync(dirname(target), { recursive: true });
  try {
    fs.rename(join(b.path, 'content'), target);
  } catch (e) {
    removeIfEmpty(dirname(target));
    return { status: 'failed', backup: b, target, ...ioFailure(e, join(b.path, 'content')) };
  }
  try {
    if (record) updateSources(registry, (cur) => [...cur.filter((r) => !(r.name === record.name && r.version === record.version)), record]);
  } catch (e) {
    fs.rename(target, join(b.path, 'content'));
    removeIfEmpty(dirname(target));
    return { status: 'failed', backup: b, target, code: 'io', message: e instanceof Error ? e.message : String(e) };
  }
  rmSync(b.path, { recursive: true, force: true });
  const root = dirname(b.path);
  if (removeIfEmpty(root)) removeIfEmpty(dirname(root));
  return { status: 'ok', backup: b, target, lines: [`已恢复 ${b.name}@${b.version} -> ${target}`, ...(record ? ['来源记录已恢复'] : [])] };
}

// 更新备份：当前版本先按更新的方式备份，再换入备份的内容，来源记录换回备份时的那一条。
function restoreUpdate(b: BackupListEntry, registry: string, fs: FsOps, now: Date): RestoreResult {
  const target = b.restoreTo;
  const name = b.name!;
  const version = b.version!;
  const oldRecord = readRecord(b.path);
  const currentRecord = readSources(registry).find((r) => r.name === name && r.version === version);
  let saved: string | undefined;
  const savedRoot = join(registry, '.backups', 'update');
  if (existsSync(target)) {
    saved = join(savedRoot, `${name}@${version}.${stampOf(now)}`);
    try {
      mkdirSync(saved, { recursive: true });
      fs.rename(target, join(saved, 'content'));
    } catch (e) {
      rmSync(saved, { recursive: true, force: true });
      return { status: 'failed', backup: b, target, ...ioFailure(e, target) };
    }
  }
  const undoSaved = (): void => {
    if (!saved) return;
    fs.rename(join(saved, 'content'), target);
    rmSync(saved, { recursive: true, force: true });
  };
  let placed = false;
  try {
    if (saved) {
      writeBackupMeta(saved, registry, name, version, target, now);
      if (currentRecord) writeFileSync(join(saved, 'source.toml'), serializeSourceRecord(currentRecord));
    }
    mkdirSync(dirname(target), { recursive: true });
    fs.rename(join(b.path, 'content'), target);
    placed = true;
    updateSources(registry, (cur) => [
      ...cur.filter((r) => !(r.name === name && r.version === version)),
      ...(oldRecord ? [oldRecord] : []),
    ]);
  } catch (e) {
    if (placed) fs.rename(target, join(b.path, 'content'));
    undoSaved();
    return { status: 'failed', backup: b, target, ...ioFailure(e, target) };
  }
  rmSync(b.path, { recursive: true, force: true });
  return {
    status: 'ok',
    backup: b,
    target,
    saved,
    lines: [`已恢复 ${name}@${version} -> ${target}`, ...(oldRecord ? ['来源记录已换回备份时的那一条'] : [])],
  };
}

export function restoreBackup(
  ctx: AgentContext,
  ref: string,
  opts: { apply: boolean; now?: Date },
  deps: { fs?: FsOps } = {},
): RestoreResult {
  const r = restoreWithoutPrune(ctx, ref, opts, deps);
  // 恢复完成之后才清理；被恢复的那份与恢复前做的那份都不删
  if (r.status === 'ok') pruneBackups(ctx, { protect: [r.backup.path, r.saved] });
  return r;
}

function restoreWithoutPrune(
  ctx: AgentContext,
  ref: string,
  opts: { apply: boolean; now?: Date },
  deps: { fs?: FsOps } = {},
): RestoreResult {
  const b = findBackup(ctx, ref);
  if (!b) return { status: 'not-found', ref };
  const target = b.restoreTo;
  const targetExists = existsSync(target);
  if (!opts.apply) {
    if (b.kind === 'view') return { status: 'preview', backup: b, target, targetExists, current: visible(target), incoming: viewBackupEntries(b.path) };
    return { status: 'preview', backup: b, target, targetExists };
  }
  const now = opts.now ?? new Date();
  const fs = deps.fs ?? realFs;
  switch (b.kind) {
    case 'view': {
      const r = restoreViewBackup(b.path, target, relinkOrder(contextFor(ctx, b.target)));
      return { status: 'ok', backup: b, target, ...r };
    }
    case 'mcp':
    case 'model':
      return { status: 'ok', backup: b, target, ...restoreFileBackup(b.path, target, now) };
    case 'uninstall':
      return restoreUninstall(b, registryDirOf(ctx), fs);
    case 'update':
      return restoreUpdate(b, registryDirOf(ctx), fs, now);
  }
}

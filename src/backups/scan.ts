// 备份扫描（registry-foundation design D8，规格 backup-restore“列出全部备份”）。
// 不维护索引：按已知位置与命名规则扫描，所以改动前产生的备份同样能列出。只读。
// 只认完全匹配命名、时间戳可解析的条目；其余一律不碰（保留清理也以这里的结果为准）。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parse } from 'smol-toml';
import { allAdapters } from '../adapters/load.js';
import { projectViewDir } from '../config.js';
import { readProjectionLock } from '../lock.js';
import { buildContext } from '../sdk/context.js';
import type { AgentContext } from '../sdk/context.js';
import { hasProjectConfig, registryDirOf } from '../service/context.js';
import { harnessTargets } from '../service/harness.js';

export type BackupKind = 'view' | 'mcp' | 'model' | 'uninstall' | 'update';

export interface BackupEntry {
  id: string; // <类型>:<目标>:<时间戳>
  kind: BackupKind;
  target: string; // 目标的短名：Agent 名（项目级加 @project）或 名@版本
  stamp: string; // 文件名里的时间戳
  createdAt: string; // ISO 时间
  path: string; // 备份本身
  restoreTo: string; // 恢复到哪里：视图目录、投影文件或注册表的版本目录
  name?: string; // 卸载与更新备份：技能名
  version?: string;
}

const STAMP = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/;

// 备份名里的时间戳（ISO 时间把冒号与点换成连字符）。不符合时返回 undefined。
export function parseStamp(stamp: string): Date | undefined {
  const m = STAMP.exec(stamp);
  if (!m) return undefined;
  const iso = `${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) || d.toISOString() !== iso ? undefined : d;
}

// <target>.bak.<时间戳>：同级目录里完全匹配的条目。wantDir：视图备份是目录，文件备份是文件。
export function siblingBackups(target: string, wantDir: boolean): Array<{ path: string; stamp: string; time: Date }> {
  const dir = dirname(target);
  if (!existsSync(dir)) return [];
  const prefix = `${basename(target)}.bak.`;
  const out: Array<{ path: string; stamp: string; time: Date }> = [];
  for (const name of readdirSync(dir)) {
    if (!name.startsWith(prefix)) continue;
    const stamp = name.slice(prefix.length);
    const time = parseStamp(stamp);
    if (!time) continue;
    const path = join(dir, name);
    try {
      if (statSync(path).isDirectory() !== wantDir) continue;
    } catch {
      continue;
    }
    out.push({ path, stamp, time });
  }
  return out;
}

// <registry>/.backups/<kind>/<名>@<版本>.<时间戳>/，须有 content/ 与可解析的 backup.toml。
function skillBackups(registry: string, kind: 'uninstall' | 'update'): BackupEntry[] {
  const root = join(registry, '.backups', kind);
  if (!existsSync(root)) return [];
  const out: BackupEntry[] = [];
  for (const entry of readdirSync(root)) {
    const m = /^(.+)@([^@]+?)\.(\d{4}-[^.]+)$/.exec(entry);
    if (!m) continue;
    const time = parseStamp(m[3]);
    const path = join(root, entry);
    if (!time || !existsSync(join(path, 'content'))) continue;
    let meta: Record<string, unknown>;
    try {
      meta = parse(readFileSync(join(path, 'backup.toml'), 'utf8')) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (meta.name !== m[1] || typeof meta.version !== 'string' || typeof meta.dir !== 'string') continue;
    // dir 是相对注册表的路径；不接受跳出注册表的写法。两种分隔符都切分（Windows 上 `..\` 也是上一级），不接受盘符
    const rel = meta.dir.split(/[\\/]/);
    if (rel.some((seg) => seg === '' || seg === '.' || seg === '..' || seg.includes(':'))) continue;
    out.push({
      id: `${kind}:${m[1]}@${m[2]}:${m[3]}`,
      kind,
      target: `${m[1]}@${m[2]}`,
      stamp: m[3],
      createdAt: time.toISOString(),
      path,
      restoreTo: join(registry, ...rel),
      name: m[1],
      version: meta.version,
    });
  }
  return out;
}

// 要扫描的目标：全部已知 Agent 的全局视图、当前项目视图、适配描述与 harness.lock 给出的投影文件。
export function backupTargets(ctx: AgentContext): Array<{ kind: 'view' | 'mcp' | 'model'; target: string; path: string }> {
  const root = ctx.projectRoot;
  const targets: Array<{ kind: 'view' | 'mcp' | 'model'; target: string; path: string }> = [];
  const seen = new Set<string>();
  const add = (kind: 'view' | 'mcp' | 'model', target: string, path: string | undefined): void => {
    // 同一路径只列一次（Codex 的 config.toml 同时承载 MCP 与模型，记为先出现的面）
    if (!path || seen.has(path)) return;
    seen.add(path);
    targets.push({ kind, target, path });
  };
  const names = [ctx.adapter.name, ...allAdapters(ctx.home).map((a) => a.name).filter((n) => n !== ctx.adapter.name)];
  for (const name of names) {
    const a = name === ctx.adapter.name ? ctx : buildContext({ agent: name, projectRoot: root, home: ctx.home, env: ctx.env, platform: ctx.platform });
    add('view', name, a.paths.viewDir);
    if (root) add('view', `${name}@project`, projectViewDir(root, a.paths.projectViewName));
    const user = harnessTargets(a.profile, undefined);
    add('mcp', name, user.mcpTarget);
    add('model', name, user.modelTarget);
    if (root && hasProjectConfig(root)) {
      const project = harnessTargets(a.profile, root);
      add('mcp', `${name}@project`, project.mcpTarget);
      add('model', `${name}@project`, project.modelTarget);
    }
    try {
      for (const t of readProjectionLock(a.paths.harnessLockFile)?.targets ?? []) {
        add(t.mcp ? 'mcp' : 'model', `${name}@lock`, t.file);
      }
    } catch {
      // 锁损坏：只用适配描述给出的位置
    }
  }
  return targets;
}

// 全部备份，从新到旧。
export function scanBackups(ctx: AgentContext): BackupEntry[] {
  const out: BackupEntry[] = [];
  for (const t of backupTargets(ctx)) {
    for (const b of siblingBackups(t.path, t.kind === 'view')) {
      out.push({ id: `${t.kind}:${t.target}:${b.stamp}`, kind: t.kind, target: t.target, stamp: b.stamp, createdAt: b.time.toISOString(), path: b.path, restoreTo: t.path });
    }
  }
  let registry: string | undefined;
  try {
    registry = registryDirOf(ctx);
  } catch {
    registry = undefined; // 全局配置无法解析：注册表位置未知，只列视图与投影的备份
  }
  if (registry) out.push(...skillBackups(registry, 'uninstall'), ...skillBackups(registry, 'update'));
  return out.sort((a, b) => (a.stamp === b.stamp ? a.id.localeCompare(b.id) : a.stamp < b.stamp ? 1 : -1));
}

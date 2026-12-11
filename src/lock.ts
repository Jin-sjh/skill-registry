import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import { parse } from 'smol-toml';
import type { HarnessLock, LockEntry, Mode, Scope } from './types.js';
import { SdkError } from './sdk/errors.js';

// TOML 基本字符串转义：反斜杠、双引号与控制字符（Windows 路径含反斜杠）。
export function q(value: string): string {
  const escapes: Record<string, string> = { '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t' };
  const body = value.replace(/[\\"\u0000-\u001f\u007f]/g, (c) =>
    escapes[c] ?? '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  );
  return '"' + body + '"';
}

export function writeLock(
  entries: LockEntry[],
  scene: string,
  mode: Mode,
  path: string,
  scope?: Scope,
  projectRoot?: string,
): void {
  const lines: string[] = [
    'schema = "2"',
    `scene = ${q(scene)}`,
    `mode = ${q(mode)}`,
  ];
  if (scope) lines.push(`scope = ${q(scope)}`);
  if (projectRoot) lines.push(`project_root = ${q(projectRoot)}`);
  lines.push('');
  for (const entry of entries) {
    lines.push('[[skills]]');
    lines.push(`name = ${q(entry.name)}`);
    lines.push(`version = ${q(entry.version)}`);
    lines.push(`hash = ${q(entry.hash)}`);
    lines.push(`scene = ${q(entry.scene)}`);
    if (entry.scope) lines.push(`scope = ${q(entry.scope)}`);
    if (entry.sourceConfig) lines.push(`source_config = ${q(entry.sourceConfig)}`);
    lines.push('');
  }
  mkdirSync(dirname(path), { recursive: true });
  const tempPath = `${path}.tmp.${process.pid}`;
  writeFileSync(tempPath, lines.join('\n'));
  renameSync(tempPath, path);
}

// ---- harness 投影 lock（记录投影目标/备份路径/受管 MCP server 名）----

// 技能 lock 里记录的技能名（即本系统上次写入视图的条目）。lock 不存在返回 undefined；
// 无法解析时抛出 LOCK_CORRUPT。
export function readLockedNames(path: string): Set<string> | undefined {
  if (!existsSync(path)) return undefined;
  try {
    const parsed = parse(readFileSync(path, 'utf8')) as Record<string, any>;
    const skills = Array.isArray(parsed.skills) ? parsed.skills : [];
    return new Set(skills.map((s: Record<string, unknown>) => String(s.name ?? '')).filter(Boolean));
  } catch (e) {
    const reason = e instanceof Error ? e.message.split('\n')[0] : String(e);
    throw new SdkError('LOCK_CORRUPT', `lock 无法读取或解析: ${path}（${reason}）。请修复或删除该文件后重试。`, {
      path,
      cause: e,
    });
  }
}

// lock 不存在返回 undefined；存在但无法读取或解析则抛错（带路径），
// 避免把损坏的 lock 当成「没有记录」而误改用户配置或丢失受管 server 集合。
export function readHarnessLock(path: string): HarnessLock | undefined {
  if (!existsSync(path)) return undefined;
  try {
    const parsed = parse(readFileSync(path, 'utf8')) as Record<string, any>;
    const stringList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
    return {
      schema: String(parsed.schema ?? '1'),
      harness: String(parsed.harness ?? ''),
      scene: parsed.scene ? String(parsed.scene) : undefined,
      projectRoot: parsed.project_root ? String(parsed.project_root) : undefined,
      mcpFile: parsed.mcp_file ? String(parsed.mcp_file) : undefined,
      mcpBackup: parsed.mcp_backup ? String(parsed.mcp_backup) : undefined,
      managedMcp: stringList(parsed.managed_mcp),
      mcpDigest: parsed.mcp_digest ? String(parsed.mcp_digest) : undefined,
      modelFile: parsed.model_file ? String(parsed.model_file) : undefined,
      modelBackup: parsed.model_backup ? String(parsed.model_backup) : undefined,
      model: parsed.model ? String(parsed.model) : undefined,
      modelDigest: parsed.model_digest ? String(parsed.model_digest) : undefined,
    };
  } catch (e) {
    const reason = e instanceof Error ? e.message.split('\n')[0] : String(e);
    throw new SdkError('LOCK_CORRUPT', `harness lock 无法读取或解析: ${path}（${reason}）。请修复或删除该文件后重试。`, {
      path,
      cause: e,
    });
  }
}

export function writeHarnessLock(lock: HarnessLock, path: string): void {
  const lines: string[] = [
    'schema = "1"',
    `harness = ${q(lock.harness)}`,
  ];
  if (lock.scene) lines.push(`scene = ${q(lock.scene)}`);
  if (lock.projectRoot) lines.push(`project_root = ${q(lock.projectRoot)}`);
  if (lock.mcpFile) lines.push(`mcp_file = ${q(lock.mcpFile)}`);
  if (lock.mcpBackup) lines.push(`mcp_backup = ${q(lock.mcpBackup)}`);
  if (lock.managedMcp.length) lines.push(`managed_mcp = [${lock.managedMcp.map(q).join(', ')}]`);
  if (lock.mcpDigest) lines.push(`mcp_digest = ${q(lock.mcpDigest)}`);
  if (lock.modelFile) lines.push(`model_file = ${q(lock.modelFile)}`);
  if (lock.modelBackup) lines.push(`model_backup = ${q(lock.modelBackup)}`);
  if (lock.model) lines.push(`model = ${q(lock.model)}`);
  if (lock.modelDigest) lines.push(`model_digest = ${q(lock.modelDigest)}`);
  lines.push('');
  mkdirSync(dirname(path), { recursive: true });
  const tempPath = `${path}.tmp.${process.pid}`;
  writeFileSync(tempPath, lines.join('\n'));
  renameSync(tempPath, path);
}

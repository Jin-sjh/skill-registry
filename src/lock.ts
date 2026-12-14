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

// ---- 投影记录（harness.lock）----
// schema 1：每个 Agent 只有一份 MCP 记录与一份模型记录。
// schema 2（scene-model 任务 2.7）：按目标文件分条，每条记录该文件的受管条目、模型、摘要、备份与最近一次投影者
// （迁移前为 harness 名，迁移后为场景名）。顶层的 harness 字段保留，旧读取方仍能看到最近一次投影的名字。

export interface ProjectionTarget {
  file: string;
  mcp: boolean; // 该文件承载 MCP 投影
  modelSide: boolean; // 该文件承载模型投影
  managed: string[]; // 受管的 server 名（投影键）
  mcpDigest?: string;
  model?: string;
  modelDigest?: string;
  backup?: string; // 该文件最近一次被同一投影者连续投影之前的备份
  scene: string; // 最近一次投影该文件的场景（迁移前为 harness 名）
}

export interface ProjectionLock {
  harness: string; // 最近一次投影的名字（与 scene 同值；迁移前为 harness 名）
  scene?: string; // 迁移前：harness 引用的场景
  projectRoot?: string;
  targets: ProjectionTarget[]; // 最近更新的在前
}

const stringList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const optStr = (v: unknown): string | undefined => (v ? String(v) : undefined);

function lockCorrupt(path: string, e: unknown): SdkError {
  const reason = e instanceof Error ? e.message.split('\n')[0] : String(e);
  return new SdkError('LOCK_CORRUPT', `harness lock 无法读取或解析: ${path}（${reason}）。请修复或删除该文件后重试。`, {
    path,
    cause: e,
  });
}

function parseLockDoc(path: string): Record<string, any> {
  try {
    return parse(readFileSync(path, 'utf8')) as Record<string, any>;
  } catch (e) {
    throw lockCorrupt(path, e);
  }
}

function legacyFromDoc(parsed: Record<string, any>): HarnessLock {
  return {
    schema: String(parsed.schema ?? '1'),
    harness: String(parsed.harness ?? ''),
    scene: optStr(parsed.scene),
    projectRoot: optStr(parsed.project_root),
    mcpFile: optStr(parsed.mcp_file),
    mcpBackup: optStr(parsed.mcp_backup),
    managedMcp: stringList(parsed.managed_mcp),
    mcpDigest: optStr(parsed.mcp_digest),
    modelFile: optStr(parsed.model_file),
    modelBackup: optStr(parsed.model_backup),
    model: optStr(parsed.model),
    modelDigest: optStr(parsed.model_digest),
  };
}

// schema 1 的记录转为按文件的记录；MCP 与模型落在同一文件时合为一条。
export function projectionFromLegacy(l: HarnessLock): ProjectionLock {
  const targets: ProjectionTarget[] = [];
  if (l.mcpFile) {
    targets.push({ file: l.mcpFile, mcp: true, modelSide: false, managed: l.managedMcp, mcpDigest: l.mcpDigest, backup: l.mcpBackup, scene: l.harness });
  }
  if (l.modelFile) {
    const same = targets.find((t) => t.file === l.modelFile);
    if (same) Object.assign(same, { modelSide: true, model: l.model, modelDigest: l.modelDigest, backup: same.backup ?? l.modelBackup });
    else targets.push({ file: l.modelFile, mcp: false, modelSide: true, managed: [], model: l.model, modelDigest: l.modelDigest, backup: l.modelBackup, scene: l.harness });
  }
  return { harness: l.harness, scene: l.scene, projectRoot: l.projectRoot, targets };
}

// lock 不存在返回 undefined；存在但无法读取或解析则抛错（带路径），
// 避免把损坏的 lock 当成「没有记录」而误改用户配置或丢失受管 server 集合。
export function readProjectionLock(path: string): ProjectionLock | undefined {
  if (!existsSync(path)) return undefined;
  const parsed = parseLockDoc(path);
  if (String(parsed.schema ?? '1') !== '2') return projectionFromLegacy(legacyFromDoc(parsed));
  const targets = (Array.isArray(parsed.targets) ? parsed.targets : []).map((t: Record<string, any>): ProjectionTarget => {
    const kind = String(t.kind ?? '');
    return {
      file: String(t.file ?? ''),
      mcp: kind === 'mcp' || kind === 'mcp+model',
      modelSide: kind === 'model' || kind === 'mcp+model',
      managed: stringList(t.managed),
      mcpDigest: optStr(t.mcp_digest),
      model: optStr(t.model),
      modelDigest: optStr(t.model_digest),
      backup: optStr(t.backup),
      scene: String(t.scene ?? parsed.harness ?? ''),
    };
  }).filter((t: ProjectionTarget) => t.file);
  return { harness: String(parsed.harness ?? ''), scene: optStr(parsed.scene), projectRoot: optStr(parsed.project_root), targets };
}

export function serializeProjectionLock(lock: ProjectionLock): string {
  const lines: string[] = ['schema = "2"', `harness = ${q(lock.harness)}`];
  if (lock.scene) lines.push(`scene = ${q(lock.scene)}`);
  if (lock.projectRoot) lines.push(`project_root = ${q(lock.projectRoot)}`);
  lines.push('');
  for (const t of lock.targets) {
    lines.push('[[targets]]');
    lines.push(`file = ${q(t.file)}`);
    lines.push(`kind = ${q(t.mcp && t.modelSide ? 'mcp+model' : t.mcp ? 'mcp' : 'model')}`);
    lines.push(`scene = ${q(t.scene)}`);
    if (t.managed.length) lines.push(`managed = [${t.managed.map(q).join(', ')}]`);
    if (t.mcpDigest) lines.push(`mcp_digest = ${q(t.mcpDigest)}`);
    if (t.model) lines.push(`model = ${q(t.model)}`);
    if (t.modelDigest) lines.push(`model_digest = ${q(t.modelDigest)}`);
    if (t.backup) lines.push(`backup = ${q(t.backup)}`);
    lines.push('');
  }
  return lines.join('\n');
}

export function writeProjectionLock(lock: ProjectionLock, path: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tempPath = `${path}.tmp.${process.pid}`;
  writeFileSync(tempPath, serializeProjectionLock(lock));
  renameSync(tempPath, path);
}

// 旧形状（恢复、健康检查、备份扫描在 C4 之前按它读取）：MCP 与模型各取最近更新的那条；
// 备份只取最近一次投影者（顶层 harness）自己投影的目标，与 schema 1 的 I-003 规则一致——
// 换了 harness 而本次没有投影的那一侧，备份不沿用。
export function legacyHarnessLock(p: ProjectionLock): HarnessLock {
  const mcpT = p.targets.find((t) => t.mcp);
  const modelT = p.targets.find((t) => t.modelSide);
  const own = (t: ProjectionTarget | undefined): string | undefined => (t && t.scene === p.harness ? t.backup : undefined);
  return {
    schema: '2',
    harness: p.harness,
    scene: p.scene,
    projectRoot: p.projectRoot,
    mcpFile: mcpT?.file,
    mcpBackup: own(mcpT),
    managedMcp: mcpT?.managed ?? [],
    mcpDigest: mcpT?.mcpDigest,
    modelFile: modelT?.file,
    modelBackup: own(modelT),
    model: modelT?.model,
    modelDigest: modelT?.modelDigest,
  };
}

// 全部目标记录的备份路径（保留清理不得删除）。
export function projectionBackups(p: ProjectionLock | undefined): string[] {
  return (p?.targets ?? []).map((t) => t.backup).filter((b): b is string => Boolean(b));
}

export function readHarnessLock(path: string): HarnessLock | undefined {
  if (!existsSync(path)) return undefined;
  const parsed = parseLockDoc(path);
  if (String(parsed.schema ?? '1') !== '2') return legacyFromDoc(parsed);
  return legacyHarnessLock(readProjectionLock(path)!);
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

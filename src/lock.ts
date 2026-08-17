import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import { parse } from 'smol-toml';
import { HARNESS_LOCK_PATH, LOCK_PATH } from './config.js';
import type { HarnessLock, LockEntry, Mode, Scope } from './types.js';

export function writeLock(
  entries: LockEntry[],
  scene: string,
  mode: Mode,
  path: string = LOCK_PATH,
  scope?: Scope,
  projectRoot?: string,
): void {
  const lines: string[] = [
    'schema = "2"',
    `scene = "${scene}"`,
    `mode = "${mode}"`,
  ];
  if (scope) lines.push(`scope = "${scope}"`);
  if (projectRoot) lines.push(`project_root = "${projectRoot}"`);
  lines.push('');
  for (const entry of entries) {
    lines.push('[[skills]]');
    lines.push(`name = "${entry.name}"`);
    lines.push(`version = "${entry.version}"`);
    lines.push(`hash = "${entry.hash}"`);
    lines.push(`scene = "${entry.scene}"`);
    if (entry.scope) lines.push(`scope = "${entry.scope}"`);
    if (entry.sourceConfig) lines.push(`source_config = "${entry.sourceConfig}"`);
    lines.push('');
  }
  mkdirSync(dirname(path), { recursive: true });
  const tempPath = `${path}.tmp.${process.pid}`;
  writeFileSync(tempPath, lines.join('\n'));
  renameSync(tempPath, path);
}

// ---- harness 投影 lock（记录投影目标/备份路径/受管 MCP server 名）----

export function readHarnessLock(path: string = HARNESS_LOCK_PATH): HarnessLock | undefined {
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
      modelFile: parsed.model_file ? String(parsed.model_file) : undefined,
      modelBackup: parsed.model_backup ? String(parsed.model_backup) : undefined,
      model: parsed.model ? String(parsed.model) : undefined,
    };
  } catch {
    return undefined;
  }
}

export function writeHarnessLock(lock: HarnessLock, path: string = HARNESS_LOCK_PATH): void {
  const lines: string[] = [
    'schema = "1"',
    `harness = "${lock.harness}"`,
  ];
  if (lock.scene) lines.push(`scene = "${lock.scene}"`);
  if (lock.projectRoot) lines.push(`project_root = "${lock.projectRoot}"`);
  if (lock.mcpFile) lines.push(`mcp_file = "${lock.mcpFile}"`);
  if (lock.mcpBackup) lines.push(`mcp_backup = "${lock.mcpBackup}"`);
  if (lock.managedMcp.length) lines.push(`managed_mcp = [${lock.managedMcp.map((s) => `"${s}"`).join(', ')}]`);
  if (lock.modelFile) lines.push(`model_file = "${lock.modelFile}"`);
  if (lock.modelBackup) lines.push(`model_backup = "${lock.modelBackup}"`);
  if (lock.model) lines.push(`model = "${lock.model}"`);
  lines.push('');
  mkdirSync(dirname(path), { recursive: true });
  const tempPath = `${path}.tmp.${process.pid}`;
  writeFileSync(tempPath, lines.join('\n'));
  renameSync(tempPath, path);
}

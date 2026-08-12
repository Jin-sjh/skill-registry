import {
  mkdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import { LOCK_PATH } from './config.js';
import type { LockEntry, Mode, Scope } from './types.js';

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

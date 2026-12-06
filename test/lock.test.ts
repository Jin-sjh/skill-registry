import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { describe, expect, it } from 'vitest';
import { readHarnessLock, writeHarnessLock, writeLock } from '../src/lock.js';

describe('lock 的 TOML 转义', () => {
  it('harness lock 往返保留带反斜杠与引号的路径', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skill-registry-lock-'));
    try {
      const path = join(dir, 'harness.lock');
      const lock = {
        schema: '1',
        harness: 'code',
        projectRoot: 'C:\\Users\\me\\proj',
        mcpFile: 'C:\\Users\\me\\proj\\.mcp.json',
        mcpBackup: 'C:\\Users\\me\\.mcp.json.bak."x"',
        managedMcp: ['search', 'db'],
        modelFile: 'C:\\Users\\me\\.claude\\settings.json',
        model: 'm',
      };
      writeHarnessLock(lock, path);
      const read = readHarnessLock(path);
      expect(read).toMatchObject({ ...lock });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('skills lock 的 project_root 可被解析回原值', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skill-registry-lock-'));
    try {
      const path = join(dir, '.skills.lock');
      writeLock([], 'work', 'lenient', path, 'project', 'D:\\Projects\\skill-registry');
      const parsed = parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
      expect(parsed.project_root).toBe('D:\\Projects\\skill-registry');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

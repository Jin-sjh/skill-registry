import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { describe, expect, it } from 'vitest';
import { projectMcp, projectModel } from '../src/harness.js';
import { readHarnessLock, writeHarnessLock, writeLock } from '../src/lock.js';
import { profileFor } from '../src/adapters/load.js';
import type { MCPDefinition } from '../src/types.js';

// 旧 profiles.ts 的 resolveProfile（按真实 home 计算路径，只读不写）
const resolveProfile = (name: string) => profileFor(name, homedir());

describe('harness lock 损坏', () => {
  const DEFINITIONS: Record<string, MCPDefinition> = {
    search: { name: 'search', type: 'stdio', command: 'node', args: ['s.js'] },
  };

  it('readHarnessLock 对无法解析的 lock 抛错并带上路径', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skill-registry-lock-'));
    try {
      const path = join(dir, 'harness.lock');
      writeFileSync(path, 'this is = = not toml');
      expect(() => readHarnessLock(path)).toThrow(path);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('projectMcp 遇到损坏的 lock 返回错误，且不改动目标 MCP 文件', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skill-registry-lock-'));
    try {
      const mcpFile = join(dir, '.mcp.json');
      const lockPath = join(dir, 'harness.lock');
      const original = JSON.stringify({ mcpServers: { handmade: { type: 'stdio', command: 'x' } } });
      writeFileSync(mcpFile, original);
      writeFileSync(lockPath, 'this is = = not toml');
      const result = projectMcp({
        name: 'code', definitions: DEFINITIONS, enabled: ['search'],
        profile: resolveProfile('codebuddy'), target: mcpFile, lockPath, dryRun: false,
      });
      expect(result.errors.length).toBe(1);
      expect(result.errors[0]).toContain(lockPath);
      expect(readFileSync(mcpFile, 'utf8')).toBe(original);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('projectModel 遇到损坏的 lock 返回错误，且不改动模型配置文件', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skill-registry-lock-'));
    try {
      const modelFile = join(dir, 'settings.json');
      const lockPath = join(dir, 'harness.lock');
      const original = JSON.stringify({ model: 'old' });
      writeFileSync(modelFile, original);
      writeFileSync(lockPath, 'this is = = not toml');
      const result = projectModel({
        name: 'code', model: 'new', profile: resolveProfile('claude-code'),
        target: modelFile, lockPath, dryRun: false,
      });
      expect(result.errors.length).toBe(1);
      expect(readFileSync(modelFile, 'utf8')).toBe(original);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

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

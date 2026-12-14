import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectMcp, projectModel, harnessRestore } from '../src/harness.js';
import { readHarnessLock } from '../src/lock.js';
import { profileFor } from '../src/adapters/load.js';
import type { MCPDefinition } from '../src/types.js';

// 旧 profiles.ts 的 resolveProfile（按真实 home 计算路径，只读不写）
const resolveProfile = (name: string) => profileFor(name, homedir());

const DEFINITIONS: Record<string, MCPDefinition> = {
  search: {
    name: 'search',
    type: 'stdio',
    command: 'npx',
    args: ['-y', 'mcp-search'],
    env: { API_KEY: '${env:API_KEY}' },
  },
  db: { name: 'db', type: 'remote', url: 'https://mcp.example.com/db' },
};

function tempDir(): { dir: string; mcpFile: string; lockPath: string } {
  const dir = mkdtempSync(join(tmpdir(), 'skill-registry-harness-'));
  return { dir, mcpFile: join(dir, '.mcp.json'), lockPath: join(dir, 'harness.lock') };
}

describe('projectMcp 合并重建', () => {
  it('保留手工 server，仅移除上次由 harness 管理的 server', () => {
    const { dir, mcpFile, lockPath } = tempDir();
    try {
      const profile = resolveProfile('codebuddy');
      // 首次投影：search + db 被 harness 接管
      const first = projectMcp({ name: 'code', definitions: DEFINITIONS, enabled: ['search', 'db'], profile, target: mcpFile, lockPath, dryRun: false });
      expect(first.errors).toEqual([]);
      // 用户随后手写一个 server
      const manual = JSON.parse(readFileSync(mcpFile, 'utf8'));
      manual.mcpServers.handmade = { type: 'stdio', command: 'python', args: ['mcp_manual.py'] };
      writeFileSync(mcpFile, JSON.stringify(manual, null, 2));

      // 第二次投影：只启用 search；db 应被移除，handmade 保留
      const second = projectMcp({ name: 'code', definitions: DEFINITIONS, enabled: ['search'], profile, target: mcpFile, lockPath, dryRun: false });
      expect(second.errors).toEqual([]);
      const after = JSON.parse(readFileSync(mcpFile, 'utf8'));
      expect(Object.keys(after.mcpServers).sort()).toEqual(['handmade', 'search']);
      expect(after.mcpServers.handmade.command).toBe('python');
      // lock 记录当前受管集合
      const lock = readHarnessLock(lockPath);
      expect(lock?.managedMcp).toEqual(['search']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('dry-run 不写文件、不备份、不产生副作用', () => {
    const { dir, mcpFile, lockPath } = tempDir();
    try {
      const profile = resolveProfile('codebuddy');
      writeFileSync(mcpFile, JSON.stringify({ mcpServers: { handmade: { type: 'stdio', command: 'x' } } }, null, 2));
      const before = readFileSync(mcpFile, 'utf8');

      const result = projectMcp({ name: 'code', definitions: DEFINITIONS, enabled: ['search'], profile, target: mcpFile, lockPath, dryRun: true });
      expect(result.actions.some((a) => a.includes('[dry-run]'))).toBe(true);
      expect(result.backup).toBeUndefined();
      expect(readFileSync(mcpFile, 'utf8')).toBe(before);
      expect(existsSync(`${mcpFile}.tmp`)).toBe(false);
      expect(readHarnessLock(lockPath)).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('备份文件随真实写入生成', () => {
    const { dir, mcpFile, lockPath } = tempDir();
    try {
      const profile = resolveProfile('codebuddy');
      writeFileSync(mcpFile, JSON.stringify({ mcpServers: { old: { type: 'stdio', command: 'a' } } }, null, 2));
      const result = projectMcp({ name: 'code', definitions: DEFINITIONS, enabled: ['search'], profile, target: mcpFile, lockPath, dryRun: false });
      expect(result.backup).toBeTruthy();
      expect(existsSync(result.backup!)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('缺失的 MCP 定义警告并跳过（lenient 语义）', () => {
    const { dir, mcpFile, lockPath } = tempDir();
    try {
      const profile = resolveProfile('codebuddy');
      const result = projectMcp({ name: 'code', definitions: DEFINITIONS, enabled: ['ghost'], profile, target: mcpFile, lockPath, dryRun: false });
      expect(result.warnings.some((w) => w.includes('跳过缺失 MCP 定义 ghost'))).toBe(true);
      const after = existsSync(mcpFile) ? JSON.parse(readFileSync(mcpFile, 'utf8')) : { mcpServers: {} };
      expect(after.mcpServers?.ghost).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('未配置 MCP 路径的 agent 跳过投影并提示', () => {
    const { dir, mcpFile, lockPath } = tempDir();
    try {
      const profile = resolveProfile('gemini'); // gemini 未配置 mcpConfigPaths（codex 自 scene-model 5.4 起有 TOML 投影）
      const result = projectMcp({ name: 'code', definitions: DEFINITIONS, enabled: ['search'], profile, target: mcpFile, lockPath, dryRun: false });
      expect(result.warnings.some((w) => w.includes('未配置 MCP 投影路径'))).toBe(true);
      expect(existsSync(mcpFile)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('projectModel 分档投影', () => {
  it('codebuddy-models：写入 models 数组并收窄 availableModels', () => {
    const { dir, lockPath } = tempDir();
    const modelFile = join(dir, 'models.json');
    try {
      const profile = resolveProfile('codebuddy');
      writeFileSync(modelFile, JSON.stringify({ models: [{ id: 'old', name: '旧模型' }], availableModels: ['old'] }, null, 2));
      const result = projectModel({ name: 'code', model: 'gpt-5', profile, target: modelFile, lockPath, dryRun: false });
      expect(result.errors).toEqual([]);
      const after = JSON.parse(readFileSync(modelFile, 'utf8'));
      expect(after.models.map((m: any) => m.id).sort()).toEqual(['gpt-5', 'old']);
      expect(after.availableModels).toEqual(['gpt-5']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('claude-settings：单值 model 字段覆盖，保留其他字段', () => {
    const { dir, lockPath } = tempDir();
    const settingsFile = join(dir, 'settings.json');
    try {
      const profile = resolveProfile('claude-code');
      writeFileSync(settingsFile, JSON.stringify({ env: { FOO: '1' } }, null, 2));
      const result = projectModel({ name: 'code', model: 'claude-sonnet-4', profile, target: settingsFile, lockPath, dryRun: false });
      expect(result.errors).toEqual([]);
      const after = JSON.parse(readFileSync(settingsFile, 'utf8'));
      expect(after.model).toBe('claude-sonnet-4');
      expect(after.env.FOO).toBe('1');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ui-only：不写文件，输出 UI 提示', () => {
    const { dir, lockPath } = tempDir();
    const target = join(dir, 'none.json');
    try {
      const profile = resolveProfile('copilot');
      const result = projectModel({ name: 'code', model: 'gpt-5', profile, target, lockPath, dryRun: false });
      expect(result.actions.some((a) => a.includes('请在 copilot 的 UI 中选择模型 gpt-5'))).toBe(true);
      expect(existsSync(target)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('harnessRestore 回滚', () => {
  it('把备份复制回目标文件', () => {
    const { dir, mcpFile } = tempDir();
    try {
      writeFileSync(mcpFile, '{"mcpServers":{}}');
      const bak = `${mcpFile}.bak.test`;
      writeFileSync(bak, '{"mcpServers":{"restored":{}}}');
      const actions = harnessRestore(bak, mcpFile);
      expect(actions[0]).toContain('已恢复');
      expect(JSON.parse(readFileSync(mcpFile, 'utf8')).mcpServers.restored).toBeDefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('备份不存在时报错不中断', () => {
    const { dir, mcpFile } = tempDir();
    try {
      const actions = harnessRestore(join(dir, 'missing.bak'), mcpFile);
      expect(actions[0]).toContain('备份不存在');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  activeProjectEnabled,
  defaultConfig,
  defaultProjectConfig,
  loadConfig,
  loadProjectConfig,
  projectConfigPath,
  projectLockPath,
  projectViewDir,
  saveConfig,
  saveProjectConfig,
} from '../src/config.js';

describe('project config', () => {
  it('在项目根目录读写同名场景', () => {
    const root = mkdtempSync(join(tmpdir(), 'skill-registry-config-'));
    try {
      const cfg = defaultProjectConfig();
      cfg.name = 'demo';
      cfg.scenes.work = { project: ['vue-debug-helper'] };
      saveProjectConfig(root, cfg);
      const loaded = loadProjectConfig(root);
      expect(loaded.inherit_global).toBe(true);
      expect(loaded.name).toBe('demo');
      expect(activeProjectEnabled(loaded, 'work')).toEqual(['vue-debug-helper']);
      expect(projectConfigPath(root)).toBe(join(root, '.skills.toml'));
      expect(projectViewDir(root, '.workbuddy')).toBe(join(root, '.workbuddy', 'skills'));
      expect(projectLockPath(root)).toBe(join(root, '.skills.lock'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('global config with harness and mcp', () => {
  it('保存并回读 harness + mcp 定义库', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skill-registry-cfg-'));
    const path = join(dir, 'config.toml');
    try {
      const cfg = defaultConfig();
      cfg.active_scene = 'work';
      cfg.active_harness = 'code';
      cfg.scenes.work = { global: ['frontend-dev'] };
      cfg.mcp = {
        search: {
          name: 'search',
          type: 'stdio',
          command: 'npx',
          args: ['-y', '@modelcontextprotocol/server-search'],
          env: { API_KEY: '${env:API_KEY}' },
          description: 'web search',
        },
        db: { name: 'db', type: 'remote', url: 'https://mcp.example.com/db' },
      };
      cfg.harnesses = {
        code: { scene: 'work', mcp: ['search', 'db'], model: 'gpt-5' },
        nocode: { scene: 'research', mcp: ['search'] },
      };
      saveConfig(cfg, path);

      const loaded = loadConfig(path);
      expect(loaded.active_harness).toBe('code');
      expect(loaded.scenes.work.global).toEqual(['frontend-dev']);
      expect(loaded.mcp?.search.type).toBe('stdio');
      expect(loaded.mcp?.search.command).toBe('npx');
      expect(loaded.mcp?.search.args).toEqual(['-y', '@modelcontextprotocol/server-search']);
      expect(loaded.mcp?.search.env).toEqual({ API_KEY: '${env:API_KEY}' });
      expect(loaded.mcp?.db.type).toBe('remote');
      expect(loaded.mcp?.db.url).toBe('https://mcp.example.com/db');
      expect(loaded.harnesses?.code).toEqual({ scene: 'work', mcp: ['search', 'db'], model: 'gpt-5' });
      expect(loaded.harnesses?.nocode).toEqual({ scene: 'research', mcp: ['search'], model: undefined });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('缺失的 mcp/harness 区块回退为空对象，不报错', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skill-registry-cfg-'));
    const path = join(dir, 'config.toml');
    try {
      writeFileSync(path, 'active_scene = "general"\nmode = "lenient"\n');
      const loaded = loadConfig(path);
      expect(loaded.mcp).toEqual({});
      expect(loaded.harnesses).toEqual({});
      expect(loaded.active_harness).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// scene-model 任务 2.2：I-002 复现。名字与值含反斜杠、双引号时写入后能读回同样的值；
// 只含普通字符的配置输出与改动前逐字节相同。
describe('I-002：配置写入统一转义', () => {
  const odd = ['back\\slash', 'dq"name', '写作'];

  it('全局配置：场景名、技能名、harness 名、active_scene、MCP 名含特殊字符时可读回', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skill-registry-i002-'));
    try {
      const file = join(dir, 'config.toml');
      const cfg = defaultConfig();
      for (const n of odd) cfg.scenes[n] = { global: [n, `${n}@^1`] };
      cfg.active_scene = odd[1];
      cfg.active_harness = odd[0];
      cfg.mcp = { [odd[1]]: { name: odd[1], type: 'stdio', command: 'C:\\bin\\x.exe', env: { 'K"1': 'v\\1' } } };
      cfg.harnesses = { [odd[0]]: { scene: odd[1], mcp: [odd[1]], model: 'm"x' } };
      saveConfig(cfg, file);
      expect(loadConfig(file)).toEqual(cfg);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('项目配置：项目名、场景名与项目订阅含特殊字符时可读回', () => {
    const root = mkdtempSync(join(tmpdir(), 'skill-registry-i002-'));
    try {
      const cfg = { name: 'p\\"q', inherit_global: true, scenes: Object.fromEntries(odd.map((n) => [n, { project: [n] }])) };
      saveProjectConfig(root, cfg);
      expect(loadProjectConfig(root)).toEqual(cfg);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('普通配置的输出与改动前逐字节相同', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skill-registry-i002-'));
    try {
      const file = join(dir, 'config.toml');
      const cfg = defaultConfig();
      cfg.scenes.work = { global: ['demo-alpha', 'demo-beta@^1'] };
      cfg.active_harness = 'dev';
      cfg.mcp = { s: { name: 's', type: 'stdio', command: 'npx', args: ['-y', 'x'], env: { A: 'b' } } };
      cfg.harnesses = { dev: { scene: 'work', mcp: ['s'], model: 'opus' } };
      saveConfig(cfg, file);
      expect(readFileSync(file, 'utf8')).toBe(
        [
          'active_scene = "general"',
          'mode = "lenient"',
          'link = "symlink"',
          'share_registry = true',
          'active_harness = "dev"',
          '',
          '[scenes.general]',
          'global = []',
          '',
          '[scenes.work]',
          'global = ["demo-alpha", "demo-beta@^1"]',
          '',
          '[[mcp]]',
          'name = "s"',
          'type = "stdio"',
          'command = "npx"',
          'args = ["-y", "x"]',
          'env = { A = "b" }',
          '',
          '[harness.dev]',
          'scene = "work"',
          'mcp = ["s"]',
          'model = "opus"',
          '',
        ].join('\n'),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

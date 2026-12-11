import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

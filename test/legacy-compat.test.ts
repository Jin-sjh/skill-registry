// 兼容层（agent-adapter-sdk 任务 3.1）：旧常量与默认上下文一致，旧签名的包装委托给显式路径的实现。
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let home: string;
const saved: Record<string, string | undefined> = {};
const KEYS = ['USERPROFILE', 'HOME', 'SKILLS_AGENT', 'SKILLS_AGENT_BY_APP'];

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'compat-'));
  for (const k of KEYS) saved[k] = process.env[k];
  process.env.USERPROFILE = home;
  process.env.HOME = home;
  delete process.env.SKILLS_AGENT_BY_APP;
  vi.resetModules();
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(home, { recursive: true, force: true });
  vi.resetModules();
});

describe('legacy/compat', () => {
  it.each(['workbuddy', 'claude-code', 'codex', 'codebuddy'])('%s：常量即默认上下文的路径', async (agent) => {
    process.env.SKILLS_AGENT = agent;
    const compat = await import('../src/legacy/compat.js');
    const ctx = compat.defaultContext();
    expect(ctx.adapter.name).toBe(agent);
    expect(compat.CONFIG_PATH).toBe(ctx.paths.configFile);
    expect(compat.VIEW_DIR).toBe(ctx.paths.viewDir);
    expect(compat.LOCK_PATH).toBe(ctx.paths.lockFile);
    expect(compat.HARNESS_LOCK_PATH).toBe(ctx.paths.harnessLockFile);
    expect(compat.REGISTRY_DIR).toBe(ctx.paths.registryDir);
    expect(compat.SHARED_REGISTRY_DIR).toBe(join(home, '.skills-registry'));
    // 默认上下文只构造一次
    expect(compat.defaultContext()).toBe(ctx);
  });

  it('旧签名包装：无参读写默认配置，registry 目录随 share_registry 切换', async () => {
    process.env.SKILLS_AGENT = 'codex';
    const compat = await import('../src/legacy/compat.js');
    const cfg = compat.loadConfig();
    expect(cfg.share_registry).toBe(true);
    expect(compat.resolveRegistryDir()).toBe(compat.SHARED_REGISTRY_DIR);
    compat.saveConfig({ ...cfg, share_registry: false });
    expect(compat.loadConfig().share_registry).toBe(false);
    expect(compat.resolveRegistryDir()).toBe(compat.REGISTRY_DIR);
    expect(compat.projectViewDir('/p').split('\\').join('/')).toBe('/p/.codex/skills');
  });
});

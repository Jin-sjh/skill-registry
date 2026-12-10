// buildContext 的派生值必须与 config.ts 的路径常量逐项相等（agent-adapter-sdk 任务 2.4）。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizer } from './_norm.js';

let home: string;
const saved: Record<string, string | undefined> = {};
const KEYS = ['USERPROFILE', 'HOME', 'SKILLS_AGENT', 'SKILLS_AGENT_BY_APP', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR'];

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'ctx-paths-'));
  for (const k of KEYS) saved[k] = process.env[k];
  process.env.USERPROFILE = home;
  process.env.HOME = home;
  for (const k of KEYS.slice(2)) delete process.env[k];
  mkdirSync(join(home, '.config', 'skills'), { recursive: true });
  writeFileSync(
    join(home, '.config', 'skills', 'agents.toml'),
    `[[agents]]\nname = "MyAgent"\nview_dir = "~/.my/skills"\nproject_view_name = ".my"\n`,
  );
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

const AGENTS = ['workbuddy', 'codebuddy', 'claude-code', 'codex', 'gemini', 'copilot', 'trae', 'MyAgent', 'unknown-one'];

describe('buildContext 与 config.ts 常量', () => {
  it.each(AGENTS)('%s：路径逐项相等', async (agent) => {
    process.env.SKILLS_AGENT = agent;
    const c = await import('../src/legacy/compat.js');
    const { buildContext } = await import('../src/sdk/context.js');
    const ctx = buildContext({ agent, home });
    expect(ctx.paths.registryDir).toBe(c.REGISTRY_DIR);
    expect(ctx.paths.viewDir).toBe(c.VIEW_DIR);
    expect(ctx.paths.configDir).toBe(c.CONFIG_DIR);
    expect(ctx.paths.configFile).toBe(c.CONFIG_PATH);
    expect(ctx.paths.lockFile).toBe(c.LOCK_PATH);
    expect(ctx.paths.harnessLockFile).toBe(c.HARNESS_LOCK_PATH);
    expect(ctx.paths.projectViewName).toBe(c.PROJECT_VIEW_NAME);
    expect(ctx.paths.skillMarker).toBe(c.SKILL_MARKER);
    expect(ctx.paths.sharedRegistryDir).toBe(c.SHARED_REGISTRY_DIR);
  });
});

describe('buildContext 的独立性', () => {
  it('注入的 home 决定全部路径；两个 context 互不影响', async () => {
    const { buildContext } = await import('../src/sdk/context.js');
    const a = buildContext({ agent: 'claude-code', home: '/homeA', env: {}, platform: 'linux' });
    const b = buildContext({ agent: 'codex', home: '/homeB', env: {}, platform: 'linux' });
    const norm = normalizer({});
    expect(norm(a.paths.viewDir)).toBe('/homeA/.claude/skills');
    expect(norm(b.paths.viewDir)).toBe('/homeB/.codex/skills');
    expect(norm(a.paths.configFile)).toBe('/homeA/.config/skills-claude-code/config.toml');
    expect(norm(b.paths.sharedRegistryDir)).toBe('/homeB/.skills-registry');
    expect(a.adapter.name).toBe('claude-code');
    expect(b.adapter.name).toBe('codex');
  });

  it('别名与大小写解析到同一描述；未知名走模板', async () => {
    const { buildContext } = await import('../src/sdk/context.js');
    expect(buildContext({ agent: 'CLAUDE', home }).adapter.name).toBe('claude-code');
    expect(buildContext({ agent: 'Foo', home }).adapter.name).toBe('foo');
    expect(buildContext({ agent: 'myagent', home }).adapter.name).toBe('MyAgent');
  });

  it('CODEX_HOME 等环境变量不改变路径', async () => {
    const { buildContext } = await import('../src/sdk/context.js');
    const base = buildContext({ agent: 'codex', home, env: {} });
    const withEnv = buildContext({
      agent: 'codex',
      home,
      env: { CODEX_HOME: join(home, 'x'), CLAUDE_CONFIG_DIR: join(home, 'y'), CODEBUDDY_CONFIG_DIR: join(home, 'z') },
    });
    expect(withEnv.paths).toEqual(base.paths);
  });

  it('不读取进程当前目录：projectRoot 只来自参数', async () => {
    const { buildContext } = await import('../src/sdk/context.js');
    expect(buildContext({ agent: 'codex', home }).projectRoot).toBeUndefined();
    expect(buildContext({ agent: 'codex', home, projectRoot: '/p' }).projectRoot).toBe('/p');
  });
});

// C0 特征测试：记录 config.ts 在每个 Agent 下由 profile 派生的路径常量（C2 起这些常量移到 legacy/compat.ts，快照不变），
// 后续 buildContext 的派生值必须与它们逐项相等（agent-adapter-sdk 任务 1.2）。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizer } from './_norm.js';

let home: string;
const saved: Record<string, string | undefined> = {};
const KEYS = ['USERPROFILE', 'HOME', 'SKILLS_AGENT', 'SKILLS_AGENT_BY_APP', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR'];

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'config-paths-'));
  for (const k of KEYS) saved[k] = process.env[k];
  process.env.USERPROFILE = home;
  process.env.HOME = home;
  for (const k of ['SKILLS_AGENT', 'SKILLS_AGENT_BY_APP', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR']) delete process.env[k];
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

describe('config.ts 路径常量', () => {
  it.each(AGENTS)('%s', async (agent) => {
    // C6 起旧常量已删除：同一组路径改由 buildContext 给出，快照保持不变即说明路径契约未变
    const { buildContext } = await import('../src/sdk/context.js');
    const p = buildContext({ agent, home, env: {} }).paths;
    const c = {
      REGISTRY_DIR: p.registryDir,
      VIEW_DIR: p.viewDir,
      CONFIG_DIR: p.configDir,
      CONFIG_PATH: p.configFile,
      LOCK_PATH: p.lockFile,
      HARNESS_LOCK_PATH: p.harnessLockFile,
      PROJECT_VIEW_NAME: p.projectViewName,
      SKILL_MARKER: p.skillMarker,
      SHARED_REGISTRY_DIR: p.sharedRegistryDir,
    };
    const norm = normalizer({ '<HOME>': home });
    const snap = Object.fromEntries(
      Object.entries({
        REGISTRY_DIR: c.REGISTRY_DIR,
        VIEW_DIR: c.VIEW_DIR,
        CONFIG_DIR: c.CONFIG_DIR,
        CONFIG_PATH: c.CONFIG_PATH,
        LOCK_PATH: c.LOCK_PATH,
        HARNESS_LOCK_PATH: c.HARNESS_LOCK_PATH,
        PROJECT_VIEW_NAME: c.PROJECT_VIEW_NAME,
        SKILL_MARKER: c.SKILL_MARKER,
        SHARED_REGISTRY_DIR: c.SHARED_REGISTRY_DIR,
      }).map(([k, v]) => [k, norm(v)]),
    );
    expect(snap).toMatchSnapshot();
  });

  it('CODEX_HOME 等环境变量不改变路径（现状）', async () => {
    const { buildContext } = await import('../src/sdk/context.js');
    const before = buildContext({ agent: 'codex', home, env: {} }).paths.viewDir;
    const env = { CODEX_HOME: join(home, 'elsewhere'), CLAUDE_CONFIG_DIR: join(home, 'c2'), CODEBUDDY_CONFIG_DIR: join(home, 'b2') };
    expect(buildContext({ agent: 'codex', home, env }).paths.viewDir).toBe(before);
  });
});

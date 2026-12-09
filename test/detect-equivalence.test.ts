// C0 特征测试：冻结“已检测到”规则在若干主目录布局下的结果（agent-adapter-sdk 任务 1.5）。
// 期望值写死而不是与自身比较；C1 把 `detect` 换成新实现后，同一张表必须仍然成立。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let home: string;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'detect-eq-'));
  for (const k of ['USERPROFILE', 'HOME']) saved[k] = process.env[k];
  process.env.USERPROFILE = home;
  process.env.HOME = home;
  vi.resetModules();
});
afterEach(() => {
  for (const k of Object.keys(saved)) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(home, { recursive: true, force: true });
  vi.resetModules();
});

async function detect(dirs: string[], customToml = ''): Promise<Record<string, boolean>> {
  for (const d of dirs) mkdirSync(join(home, d), { recursive: true });
  if (customToml) {
    mkdirSync(join(home, '.config', 'skills'), { recursive: true });
    writeFileSync(join(home, '.config', 'skills', 'agents.toml'), customToml);
    vi.resetModules();
  }
  const { allProfiles } = await import('../src/profiles.js');
  const { listAgents } = await import('../src/service/agents.js');
  const entries = listAgents(allProfiles(), 'workbuddy', { home });
  return Object.fromEntries(entries.map((e) => [e.name, e.installed]));
}

const NONE = { workbuddy: false, codebuddy: false, 'claude-code': false, codex: false, gemini: false, copilot: false, trae: false };

describe('已检测到规则', () => {
  it('空主目录：全部未检测到', async () => {
    expect(await detect([])).toEqual(NONE);
  });

  it('.claude 与 .codex', async () => {
    expect(await detect(['.claude', '.codex'])).toEqual({ ...NONE, 'claude-code': true, codex: true });
  });

  it('各内置 Agent 的目录各自只点亮自己（copilot=.agents，trae=.traecli）', async () => {
    expect(await detect(['.workbuddy', '.codebuddy', '.gemini', '.agents', '.traecli'])).toEqual({
      ...NONE,
      workbuddy: true,
      codebuddy: true,
      gemini: true,
      copilot: true,
      trae: true,
    });
  });

  it('视图目录自身存在而上级不存在不可能；仅 .config 存在不算', async () => {
    expect(await detect(['.config/skills'])).toEqual(NONE);
  });

  it('视图目录直接位于主目录下的自定义 Agent：以视图目录自身为准', async () => {
    const toml = `[[agents]]\nname = "flat"\nview_dir = ${JSON.stringify(join(home, 'flat-skills'))}\n`;
    const without = await detect([], toml);
    expect(without.flat).toBe(false);
    rmSync(join(home, '.config'), { recursive: true, force: true });
    const withDir = await detect(['flat-skills'], toml);
    expect(withDir.flat).toBe(true);
  });

  it('自定义 Agent 的视图目录上级存在即检测到', async () => {
    const toml = `[[agents]]\nname = "deep"\nview_dir = ${JSON.stringify(join(home, '.deep', 'skills'))}\n`;
    expect((await detect(['.deep'], toml)).deep).toBe(true);
  });

  it('同名覆盖内置：codex 改了视图目录后按新目录判断', async () => {
    const toml = `[[agents]]\nname = "codex"\nview_dir = ${JSON.stringify(join(home, '.codex2', 'skills'))}\n`;
    const r = await detect(['.codex'], toml);
    expect(r.codex).toBe(false);
  });
});

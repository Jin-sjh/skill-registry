import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let home: string;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'profiles-case-'));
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

describe('自定义 Agent 名含大写字母', () => {
  it('resolveProfile 不区分大小写匹配，并使用 agents.toml 里的配置而不是模板路径', async () => {
    mkdirSync(join(home, '.config', 'skills'), { recursive: true });
    const view = join(home, 'custom-view');
    writeFileSync(
      join(home, '.config', 'skills', 'agents.toml'),
      `[[agents]]\nname = "MyAgent"\nview_dir = ${JSON.stringify(view)}\n`,
    );
    const { profileFor } = await import('../src/adapters/load.js');
    const { knownProfiles } = await import('../src/agents/resolve.js');
    const resolveProfile = (n: string) => profileFor(n, home);
    const allProfiles = () => knownProfiles(home);
    expect(allProfiles().map((p) => p.name)).toContain('MyAgent');
    for (const n of ['MyAgent', 'myagent', 'MYAGENT']) {
      const p = resolveProfile(n);
      expect(p.name).toBe('MyAgent');
      expect(p.viewDir).toBe(view);
    }
  });
});

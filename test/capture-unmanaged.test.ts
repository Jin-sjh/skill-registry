// 抓取：Agent 视图里的真实技能（未经同步、不在 lock 里）也要算进去，按 SKILL.md 的版本匹配注册表。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let home: string;
const KEYS = ['USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR', 'SKILLS_AGENT'];
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of KEYS) saved[k] = process.env[k];
  home = mkdtempSync(join(tmpdir(), 'capu-'));
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(home, { recursive: true, force: true });
  vi.resetModules();
});

function skill(dir: string, name: string, version: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\nversion: ${version}\n---\n# ${name}\n`);
}

describe('抓取包含视图里未纳管的真实技能', () => {
  it('视图里的真实目录（SKILL.md 版本在注册表里）出现在抓取结果中', async () => {
    Object.assign(process.env, { USERPROFILE: home, HOME: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local') });
    for (const k of ['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR', 'SKILLS_AGENT']) delete process.env[k];
    skill(join(home, '.skills-registry', 'my-tool', '1.0.0'), 'my-tool', '1.0.0');
    mkdirSync(join(home, '.claude', 'skills'), { recursive: true });
    skill(join(home, '.claude', 'skills', 'my-tool'), 'my-tool', '1.0.0'); // 真实目录，未经同步，不在 lock 里
    const { dispatch } = await import('../src/electron/api.js');
    expect((await dispatch('workbench.init', {})).ok).toBe(true);
    expect((await dispatch('migrate.run', { apply: true })).ok).toBe(true);
    const prev = await dispatch('scene.capture', { name: 'cap', fromAgent: 'claude-code' });
    expect(prev.ok).toBe(true);
    expect(prev.data.skills).toEqual(['my-tool@1.0.0']);
  });
});

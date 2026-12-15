// 状态接口的短缓存：5 秒内重复读取复用结果；任何写操作之后立即失效。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let home: string;
const KEYS = ['USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR', 'SKILLS_AGENT'];
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of KEYS) saved[k] = process.env[k];
  home = mkdtempSync(join(tmpdir(), 'apic-'));
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(home, { recursive: true, force: true });
  vi.useRealTimers();
  vi.resetModules();
});

describe('状态接口缓存', () => {
  it('5 秒内复用结果；写操作后失效；超过 5 秒重新计算', async () => {
    Object.assign(process.env, { USERPROFILE: home, HOME: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local') });
    for (const k of ['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR', 'SKILLS_AGENT']) delete process.env[k];
    mkdirSync(join(home, '.skills-registry', 'skill-a', '1.0.0'), { recursive: true });
    writeFileSync(join(home, '.skills-registry', 'skill-a', '1.0.0', 'SKILL.md'), '---\nname: skill-a\nversion: 1.0.0\n---\n# a\n');
    const { dispatch } = await import('../src/electron/api.js');
    expect((await dispatch('workbench.init', {})).ok).toBe(true);
    expect((await dispatch('migrate.run', { apply: true })).ok).toBe(true);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
    const a = await dispatch('workbench.state', {});
    expect(await dispatch('workbench.state', {})).toBe(a); // 命中缓存，同一对象
    expect((await dispatch('library.list', {})).ok).toBe(true);

    expect((await dispatch('scene.add', { name: 'work' })).ok).toBe(true); // 写操作：失效
    expect(await dispatch('workbench.state', {})).not.toBe(a);

    const b = await dispatch('workbench.state', {});
    vi.setSystemTime(new Date('2030-01-01T00:00:06Z')); // 超过 5 秒
    expect(await dispatch('workbench.state', {})).not.toBe(b);
  });
});

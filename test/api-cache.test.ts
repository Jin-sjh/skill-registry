// 状态接口持久缓存：切换时立即返回缓存；后台用文件状态检查外部改动，有变化才重算并通知；应用内写操作立即失效。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let home: string;
const KEYS = ['USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR', 'SKILLS_AGENT'];
const saved: Record<string, string | undefined> = {};
const tick = () => new Promise((r) => setTimeout(r, 30));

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
  vi.resetModules();
});

function skill(name: string): void {
  const dir = join(home, '.skills-registry', name, '1.0.0');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\nversion: 1.0.0\n---\n# ${name}\n`);
}

describe('状态接口持久缓存', () => {
  it('命中缓存立即返回；应用外改动后台检查并通知；应用内写操作立即失效', async () => {
    Object.assign(process.env, { USERPROFILE: home, HOME: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local') });
    for (const k of ['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR', 'SKILLS_AGENT']) delete process.env[k];
    skill('skill-a');
    const api = await import('../src/electron/api.js');
    expect((await api.dispatch('workbench.init', {})).ok).toBe(true);
    expect((await api.dispatch('migrate.run', { apply: true })).ok).toBe(true);
    const notify = vi.fn();
    api.setStateChangedListener(notify);

    const a = await api.dispatch('library.list', {});
    expect(a.ok).toBe(true);
    expect(await api.dispatch('library.list', {})).toBe(a); // 命中缓存，同一对象
    await tick();
    expect(notify).not.toHaveBeenCalled(); // 没有改动，后台检查不通知

    skill('skill-b'); // 应用外改动（直接写注册表目录）
    expect(await api.dispatch('library.list', {})).toBe(a); // 立即返回旧缓存，不阻塞
    await tick();
    expect(notify).toHaveBeenCalled(); // 后台检查发现变化，重算并通知
    const b = await api.dispatch('library.list', {});
    expect(b).not.toBe(a);
    expect(JSON.stringify(b.data)).toContain('skill-b');

    await api.dispatch('health.check', {}); // 只读检查不应使缓存失效
    expect(await api.dispatch('library.list', {})).toBe(b);

    expect((await api.dispatch('scene.add', { name: 'work' })).ok).toBe(true); // 应用内写操作：立即失效
    expect(await api.dispatch('library.list', {})).not.toBe(b);
  });
});

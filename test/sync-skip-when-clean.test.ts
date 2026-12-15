// 加入/移除技能时，只同步确实不一致的 Agent 视图：视图已一致时不同步、不备份（否则每次操作都要整份备份与复制）。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let home: string;
const KEYS = ['USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR', 'SKILLS_AGENT'];
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of KEYS) saved[k] = process.env[k];
  home = mkdtempSync(join(tmpdir(), 'skip-'));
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
const backups = (): string[] => readdirSync(join(home, '.claude')).filter((n) => n.startsWith('skills.bak.'));

describe('加入/移除技能只同步不一致的视图', () => {
  it('视图已一致时不备份；真正改动活动场景时才同步备份', async () => {
    Object.assign(process.env, { USERPROFILE: home, HOME: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local') });
    for (const k of ['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR', 'SKILLS_AGENT']) delete process.env[k];
    skill('skill-a');
    skill('skill-b');
    mkdirSync(join(home, '.claude', 'skills'), { recursive: true });
    const { dispatch } = await import('../src/electron/api.js');
    expect((await dispatch('workbench.init', {})).ok).toBe(true);
    expect((await dispatch('migrate.run', { apply: true })).ok).toBe(true);
    expect((await dispatch('scene.add', { name: 'work' })).ok).toBe(true);

    // 真正改动（活动场景 general 加入 skill-a）：需要同步，视图里出现它
    expect((await dispatch('scene.addSkill', { scene: 'general', skill: 'skill-a' })).ok).toBe(true);
    expect(existsSync(join(home, '.claude', 'skills', 'skill-a', 'SKILL.md'))).toBe(true);
    const afterFirst = backups().length;

    // 已经在场景里的技能再加一次：视图已一致，不备份
    expect((await dispatch('scene.addSkill', { scene: 'general', skill: 'skill-a' })).ok).toBe(true);
    expect(backups().length).toBe(afterFirst);

    // 改的是非活动场景 work：各 Agent 的视图不变，不备份
    expect((await dispatch('scene.addSkill', { scene: 'work', skill: 'skill-b' })).ok).toBe(true);
    expect(backups().length).toBe(afterFirst);

    // 移除活动场景里的技能：按设计视图条目保留（删除要 --prune）；但残留条目让视图不一致，所以这次要同步，不能被当成“已一致”跳过
    expect((await dispatch('scene.removeSkill', { scene: 'general', skill: 'skill-a' })).ok).toBe(true);
    expect(existsSync(join(home, '.claude', 'skills', 'skill-a'))).toBe(true);
    expect(backups().length).toBeGreaterThan(afterFirst);
  });
});

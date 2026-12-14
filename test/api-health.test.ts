// desktop-ui-v2 任务 5.1、5.2：Agent 与设置、健康与备份的 IPC。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cli } from './_cli.js';
import { sandboxEnv, writeSkill } from './fixtures/scene-legacy/build.js';

type Res = { ok: boolean; data?: any; error?: string };
type D = (m: string, p?: Record<string, any>) => Promise<Res>;
let home: string;
let proj: string;
const saved: Record<string, string | undefined> = {};
const KEYS = ['USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR', 'SKILLS_AGENT'];

function tree(dir0: string): Record<string, string> {
  const dir = dir0;
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      let dir = false;
      try {
        dir = statSync(p).isDirectory();
      } catch {
        out[relative(dir0, p).replace(/\\/g, '/')] = 'dangling';
        continue;
      }
      if (dir) walk(p);
      else out[relative(dir0, p).replace(/\\/g, '/')] = readFileSync(p, 'base64');
    }
  };
  walk(dir);
  return out;
}

async function setup(): Promise<D> {
  mkdirSync(join(home, '.claude'), { recursive: true });
  mkdirSync(join(proj, '.git'), { recursive: true });
  writeSkill(join(home, '.skills-registry', 'alpha', '1.0.0'), 'alpha', '1.0.0');
  writeSkill(join(home, '.skills-registry', 'beta', '1.0.0'), 'beta', '1.0.0');
  const env = sandboxEnv(home, 'claude-code');
  for (const args of [['init', '--apply'], ['config', 'set', 'link', 'copy']]) expect(cli(args, { home, cwd: proj, env }).code).toBe(0);
  for (const [k, v] of Object.entries(sandboxEnv(home))) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  vi.resetModules();
  const d = (await import('../src/electron/api.js')).dispatch as D;
  await d('scene.addSkill', { scene: 'general', skill: 'alpha' });
  await d('scene.addSkill', { scene: 'general', skill: 'beta' });
  const sy = await d('workbench.sync', { dryRun: false, prune: false });
  expect(sy.ok).toBe(true);
  return d;
}

beforeEach(() => {
  for (const k of KEYS) saved[k] = process.env[k];
  home = mkdtempSync(join(tmpdir(), 'api-hl-'));
  proj = join(home, 'proj');
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(home, { recursive: true, force: true });
  vi.resetModules();
});

describe('agents.* 与 settings.*', () => {
  it('设置：模式与同步方式修改生效；非法值被拒绝且设置不变', async () => {
    const d = await setup();
    expect((await d('settings.set', { key: 'mode', value: 'strict' })).ok).toBe(true);
    expect((await d('settings.get', { key: 'mode' })).data.value).toBe('strict');
    expect((await d('settings.set', { key: 'link', value: 'symlink' })).ok).toBe(true);
    const before = tree(home);
    expect((await d('settings.set', { key: 'mode', value: 'weird' })).ok).toBe(false);
    expect((await d('settings.set', { key: 'nope', value: 'x' })).ok).toBe(false);
    expect((await d('settings.set', { key: 'tier-preset', value: 'no-such-preset' })).ok).toBe(false);
    expect(tree(home)).toEqual(before);
    expect((await d('settings.get', { key: 'mode' })).data.value).toBe('strict');
  });

  it('各面支持状态来自适配描述：技能总是可写，三个面都有值', async () => {
    const d = await setup();
    const rows = (await d('agents.list')).data.agents as any[];
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const a of rows) {
      expect(a.facets.skills).toBe('write');
      expect(['write', 'declared', 'absent']).toContain(a.facets.mcp);
      expect(typeof a.viewDir).toBe('string');
    }
  });

  it('覆盖路径：相对路径与不存在的目录被拒绝，设置不变；存在的目录被接受', async () => {
    const d = await setup();
    const before = tree(home);
    expect((await d('agents.setPath', { agent: 'claude-code', facet: 'skills', path: 'relative/dir' })).ok).toBe(false);
    const missing = join(home, 'does', 'not', 'exist');
    const r = await d('agents.setPath', { agent: 'claude-code', facet: 'skills', path: missing });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('不存在');
    expect((await d('agents.setPath', { agent: 'claude-code', facet: 'bogus', path: home })).ok).toBe(false);
    expect(tree(home)).toEqual(before);
    const good = join(home, 'custom-skills');
    mkdirSync(good);
    expect((await d('agents.setPath', { agent: 'claude-code', facet: 'skills', path: good })).ok).toBe(true);
    expect(isAbsolute(good)).toBe(true);
  });
});

describe('health.* 与 backups.*', () => {
  const dangling = (name: string) => {
    const at = join(home, '.claude', 'skills', name);
    rmSync(at, { recursive: true, force: true });
    symlinkSync(join(home, 'gone'), at, process.platform === 'win32' ? 'junction' : 'dir');
  };

  it('悬空链接与过期副本被检出；一键修复前先备份，修复后复查通过', async () => {
    const d = await setup();
    dangling('alpha');
    writeFileSync(join(home, '.skills-registry', 'beta', '1.0.0', 'SKILL.md'), '---\nname: beta\nversion: 1.0.0\ndescription: changed\n---\n\n# changed\n');
    const chk = await d('health.check', { agent: 'claude-code' });
    expect(chk.ok).toBe(true);
    const ids = chk.data.items.filter((i: any) => i.level !== 'ok').map((i: any) => `${i.name}:${i.fix}`);
    expect(ids).toContain('alpha:relink');
    expect(ids).toContain('beta:recopy');
    const fix = await d('health.fix', { agent: 'claude-code' });
    expect(fix.ok).toBe(true);
    expect(fix.data.backups.length).toBeGreaterThan(0);
    expect(fix.data.fixed.map((f: any) => f.name).sort()).toEqual(['alpha', 'beta']);
    expect(fix.data.after.summary.error).toBe(0);
    expect(fix.data.after.items.filter((i: any) => i.fix)).toEqual([]);
  });

  it('配置损坏：检出并说明原因，一键修复不改它', async () => {
    const d = await setup();
    const ok = await d('health.check', { agent: 'claude-code' });
    const victim = ok.data.items.find((i: any) => i.id === 'config.global').path as string;
    expect(existsSync(victim)).toBe(true);
    writeFileSync(victim, 'this is = = not toml [[[');
    const before = readFileSync(victim, 'utf8');
    const chk = await d('health.check', { agent: 'claude-code' });
    expect(chk.ok).toBe(true);
    const bad = chk.data.items.find((i: any) => i.id === 'config.global');
    expect(bad.level).toBe('error');
    expect(bad.message.length).toBeGreaterThan(5);
    const fix = await d('health.fix', { agent: 'claude-code' });
    expect(fix.ok).toBe(true);
    expect(fix.data.fixed).toEqual([]);
    expect(readFileSync(victim, 'utf8')).toBe(before);
  });

  it('备份：修复产生的视图备份可列出；恢复默认预览不写文件，确认后恢复', async () => {
    const d = await setup();
    dangling('alpha');
    await d('health.fix', { agent: 'claude-code' });
    const list = (await d('backups.list', { agent: 'claude-code' })).data as any[];
    const view = list.find((b) => b.kind === 'view' || /view/i.test(String(b.kind)));
    expect(view).toBeTruthy();
    const before = tree(home);
    const prev = await d('backups.restore', { ref: view.id, agent: 'claude-code' });
    expect(prev.ok).toBe(true);
    expect(prev.data.status).toBe('preview');
    expect(tree(home)).toEqual(before);
    expect((await d('backups.restore', { ref: 'no-such-backup', agent: 'claude-code' })).ok).toBe(false);
    const done = await d('backups.restore', { ref: view.id, apply: true, agent: 'claude-code' });
    expect(done.ok).toBe(true);
    expect(done.data.status).toBe('ok');
  });
});

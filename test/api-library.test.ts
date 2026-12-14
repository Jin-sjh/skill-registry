// desktop-ui-v2 任务 4.1、4.3：技能库与 MCP 的 IPC。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cli } from './_cli.js';
import { sandboxEnv, writeSkill } from './fixtures/scene-legacy/build.js';

type Res = { ok: boolean; data?: any; error?: string };
type D = (m: string, p?: Record<string, any>) => Promise<Res>;
let home: string;
let proj: string;
const saved: Record<string, string | undefined> = {};
const KEYS = ['USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR', 'SKILLS_AGENT'];

function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(dir, p).replace(/\\/g, '/')] = readFileSync(p, 'base64');
    }
  };
  walk(dir);
  return out;
}

// 一个本地来源目录：里面有 pkg-a（1.0.0）
function makeSource(version = '1.0.0'): string {
  const src = join(home, 'src');
  rmSync(src, { recursive: true, force: true });
  writeSkill(join(src, 'pkg-a'), 'pkg-a', version);
  return src;
}

async function setup(): Promise<D> {
  mkdirSync(join(home, '.claude'), { recursive: true });
  mkdirSync(join(proj, '.git'), { recursive: true });
  expect(cli(['init', '--apply'], { home, cwd: proj, env: sandboxEnv(home, 'claude-code') }).code).toBe(0);
  for (const [k, v] of Object.entries(sandboxEnv(home))) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  vi.resetModules();
  return (await import('../src/electron/api.js')).dispatch as D;
}

beforeEach(() => {
  for (const k of KEYS) saved[k] = process.env[k];
  home = mkdtempSync(join(tmpdir(), 'api-lib-'));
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

describe('library.*', () => {
  it('安装：预览不写注册表；确认后入库；再装同一个显示已存在；同名异内容为冲突被拒', async () => {
    const d = await setup();
    const src = makeSource();
    const reg = join(home, '.skills-registry');
    const before = tree(home);
    const prev = await d('library.install', { source: src, all: true });
    expect(prev.ok).toBe(true);
    expect(prev.data.status).toBe('preview');
    expect(prev.data.skills.map((s: any) => `${s.name}@${s.version}:${s.state}`)).toEqual(['pkg-a@1.0.0:new']);
    expect(tree(home)).toEqual(before);
    const done = await d('library.install', { source: src, all: true, apply: true });
    expect(done.ok).toBe(true);
    expect(existsSync(join(reg, 'pkg-a', '1.0.0', 'SKILL.md'))).toBe(true);
    expect((await d('library.install', { source: src, all: true })).data.skills[0].state).toBe('exists');
    expect((await d('library.install', { source: join(home, 'nope'), all: true })).ok).toBe(false);
    expect((await d('library.list')).data.rows.map((r: any) => r.name)).toContain('pkg-a');
  });

  it('卸载：必须点名版本；预览不写；被订阅时返回订阅信息（不自动执行），force 才执行', async () => {
    const d = await setup();
    const src = makeSource();
    await d('library.install', { source: src, all: true, apply: true });
    writeSkill(join(home, '.skills-registry', 'pkg-a', '2.0.0'), 'pkg-a', '2.0.0');
    const need = await d('library.uninstall', { target: 'pkg-a' });
    expect(need.ok).toBe(false);
    expect(need.data.versions.sort()).toEqual(['1.0.0', '2.0.0']);
    await d('scene.addSkill', { scene: 'general', skill: 'pkg-a' });
    const before = tree(home);
    expect((await d('library.uninstall', { target: 'pkg-a@2.0.0' })).data.subscribers.length).toBeGreaterThan(0); // 预览也带出订阅信息
    const sub = await d('library.uninstall', { target: 'pkg-a@2.0.0', apply: true });
    expect(sub.ok).toBe(false);
    expect(sub.data.status).toBe('subscribed');
    expect(sub.error).toContain('订阅');
    expect(sub.data.subscribers.length).toBeGreaterThan(0);
    expect(tree(home)).toEqual(before);
    const prev = await d('library.uninstall', { target: 'pkg-a@2.0.0', force: true });
    expect(prev.data.status).toBe('preview');
    expect(tree(home)).toEqual(before);
    expect((await d('library.uninstall', { target: 'pkg-a@2.0.0', apply: true, force: true })).ok).toBe(true);
    expect(existsSync(join(home, '.skills-registry', 'pkg-a', '2.0.0'))).toBe(false);
    expect((await d('library.uninstall', { target: 'nope@1.0.0' })).ok).toBe(false);
  });

  it('检查更新只读；来源出了新版本时报 new-version，确认后才安装', async () => {
    const d = await setup();
    await d('library.install', { source: makeSource('1.0.0'), all: true, apply: true });
    makeSource('1.1.0');
    const before = tree(home);
    const chk = await d('library.update', {});
    expect(chk.ok).toBe(true);
    expect(chk.data.status).toBe('checked');
    expect(chk.data.entries.find((e: any) => e.name === 'pkg-a').state).toBe('new-version');
    expect(tree(home)).toEqual(before);
    expect((await d('library.update', { apply: true })).ok).toBe(false); // 执行必须点名
    expect((await d('library.update', { name: 'pkg-a', apply: true })).ok).toBe(true);
    expect(existsSync(join(home, '.skills-registry', 'pkg-a', '1.1.0'))).toBe(true);
  });

  it('why 显示来源；孤立版本只读：没有任何写入方法', async () => {
    const d = await setup();
    await d('library.install', { source: makeSource(), all: true, apply: true });
    await d('scene.addSkill', { scene: 'general', skill: 'pkg-a' });
    const w = await d('library.why', { name: 'pkg-a' });
    expect(w.ok).toBe(true);
    expect(w.data.status).toBe('ok');
    expect(w.data.versions.length).toBeGreaterThan(0);
    writeSkill(join(home, '.skills-registry', 'pkg-a', '0.9.0'), 'pkg-a', '0.9.0');
    const before = tree(home);
    const o = await d('library.orphans');
    expect(o.data.map((x: any) => `${x.name}@${x.version}`)).toContain('pkg-a@0.9.0');
    expect(tree(home)).toEqual(before);
    for (const m of ['library.removeOrphan', 'library.cleanOrphans', 'library.prune']) expect((await d(m)).error).toContain('未知方法');
  });
});

describe('mcp.*', () => {
  const stdio = { name: 'srv', type: 'stdio', command: 'echo', args: ['hi'] };

  it('新增校验：stdio 需要 command，remote 需要 http(s) url，env 值必须是字符串', async () => {
    const d = await setup();
    const before = tree(home);
    for (const def of [
      { name: 'a', type: 'stdio' },
      { name: 'b', type: 'remote' },
      { name: 'c', type: 'remote', url: 'ftp://x' },
      { name: 'd', type: 'weird', command: 'x' },
      { name: '', type: 'stdio', command: 'x' },
      { name: 'e', type: 'stdio', command: 'x', env: { K: 1 } },
    ]) expect((await d('mcp.add', { def })).ok, JSON.stringify(def)).toBe(false);
    expect(tree(home)).toEqual(before);
    expect((await d('mcp.add', { def: { name: 'r', type: 'remote', url: 'https://x.example/mcp' } })).ok).toBe(true);
    expect((await d('mcp.add', { def: { ...stdio, env: { A: '1', B: '2' } } })).ok).toBe(true);
    expect((await d('mcp.list')).data.find((m: any) => m.name === 'srv').def.env).toEqual({ A: '1', B: '2' });
  });

  it('编辑：切换类型时按合并后的整体校验；不存在的被拒', async () => {
    const d = await setup();
    await d('mcp.add', { def: stdio });
    expect((await d('mcp.edit', { name: 'srv', patch: { type: 'remote' } })).ok).toBe(false); // 缺 url
    expect((await d('mcp.edit', { name: 'srv', patch: { type: 'remote', url: 'https://x.example/mcp' } })).ok).toBe(true);
    expect((await d('mcp.edit', { name: 'srv', patch: { env: { K: 2 } } })).ok).toBe(false);
    expect((await d('mcp.edit', { name: 'nope', patch: { description: 'x' } })).ok).toBe(false);
  });

  it('删除：被场景引用时拒绝并列出引用场景；force 才删除并摘掉引用', async () => {
    const d = await setup();
    await d('mcp.add', { def: stdio });
    await d('scene.add', { name: 'work' });
    await d('scene.addMcp', { name: 'work', mcp: 'srv' });
    const before = tree(home);
    const r = await d('mcp.remove', { name: 'srv' });
    expect(r.ok).toBe(false);
    expect(r.data.references.map((x: any) => x.scene)).toEqual(['work']);
    expect(tree(home)).toEqual(before);
    expect((await d('mcp.remove', { name: 'srv', force: true })).ok).toBe(true);
    expect((await d('scene.show', { name: 'work' })).data.shared.mcp).toEqual([]);
  });
});

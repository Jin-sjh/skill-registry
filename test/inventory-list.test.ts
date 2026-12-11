// registry-foundation C4 任务 5.2：以注册表为主的 list（规格 skill-inventory“以注册表为主的列表”“列表的过滤”“原有的解析结果列表”）。
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createClient } from '../src/sdk/index.js';
import { cli, cliAsync, makeCwd } from './_cli.js';
import { skillMd } from './_zip.js';

let base: string;
let home: string;
let cwd: string;
let registry: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sr-list-'));
  home = join(base, 'home');
  cwd = makeCwd(base);
  registry = join(home, '.skills-registry');
  plant('demo', '1.0.0');
  plant('other', '2.0.0');
  mkdirSync(join(home, '.claude'), { recursive: true }); // 检测到 claude-code
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

function plant(name: string, version: string): string {
  const dir = join(registry, name, version);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), skillMd(name, version));
  return dir;
}
function client(agent: string, projectRoot?: string) {
  return createClient({ agent, home, projectRoot, env: {} });
}
const run = (...args: string[]) => cli(args, { home, cwd });
const runJson = (...args: string[]) => JSON.parse(cli(['--json', ...args], { home, cwd }).out).data;
type Row = { name: string; version: string; source: unknown; inActiveScene: boolean; scenes: string[]; agents: Array<{ agent: string; state: string }> };
const rowOf = (data: { rows: Row[] }, name: string): Row => data.rows.find((r) => r.name === name)!;

// claude-code：demo 是指向注册表版本目录的链接；codex：demo 是同步后被改动的副本
function twoAgents(): void {
  const claude = client('claude-code');
  claude.settings.set({ mode: 'strict', link: 'copy' });
  claude.scene.add('demo');
  const entry = join(home, '.claude', 'skills', 'demo');
  rmSync(entry, { recursive: true, force: true });
  symlinkSync(join(registry, 'demo', '1.0.0'), entry, process.platform === 'win32' ? 'junction' : 'dir');

  const codex = client('codex');
  codex.settings.set({ mode: 'strict', link: 'copy' });
  codex.scene.add('demo');
  writeFileSync(join(home, '.codex', 'skills', 'demo', 'SKILL.md'), `${skillMd('demo', '1.0.0')}\nedited\n`);
}

describe('以注册表为主的列表', () => {
  it('多 Agent 的生效情况与链接状态', () => {
    twoAgents();
    const data = client('claude-code').registry.list();
    expect(data).toMatchObject({ status: 'ok', registry, activeScene: 'general', agents: ['claude-code', 'codex'] });
    if (data.status !== 'ok') return;
    expect(data.rows.map((r) => `${r.name}@${r.version}`)).toEqual(['demo@1.0.0', 'other@2.0.0']);
    expect(rowOf(data, 'demo')).toMatchObject({
      inActiveScene: true,
      scenes: ['general'],
      agents: [
        { agent: 'claude-code', state: 'link' },
        { agent: 'codex', state: 'copy-stale' },
      ],
    });
    expect(rowOf(data, 'other')).toMatchObject({ inActiveScene: false, scenes: [], agents: [] });

    const out = run('--agent', 'claude-code', 'list').out; // 显式 --agent：只看这个 Agent
    expect(out).toMatch(/demo@1\.0\.0 .*claude-code\(link\)/);
    expect(out).not.toContain('codex(');
    const all = cli(['list'], { home, cwd, env: { SKILLS_AGENT: 'claude-code' } }).out;
    expect(all).toMatch(/demo@1\.0\.0 .*claude-code\(link\), codex\(copy-stale\)/);
    expect(all).toMatch(/other@2\.0\.0 .*Agent: -/);
  });

  it('未检测到的 Agent 不列出', () => {
    const data = client('claude-code').registry.list();
    expect(data.status === 'ok' && data.agents).toEqual(['claude-code']);
  });

  it('来源：没有记录时为“未知”，有记录时给出类型与位置', async () => {
    const src = join(base, 'src-demo');
    mkdirSync(src);
    writeFileSync(join(src, 'SKILL.md'), skillMd('fresh', '1.0.0'));
    await cliAsync(['--agent', 'claude-code', 'install', src, '--apply'], { home, cwd });
    const data = runJson('--agent', 'claude-code', 'list');
    expect(rowOf(data, 'demo').source).toBeNull();
    expect(rowOf(data, 'fresh').source).toMatchObject({ kind: 'local', location: src });
    const out = run('--agent', 'claude-code', 'list').out;
    expect(out).toMatch(/demo@1\.0\.0 .*来源: 未知/);
    expect(out).toContain(`来源: 本地 ${src}`);
  });

  it('点开头的目录不出现', () => {
    mkdirSync(join(registry, '.backups', 'uninstall', 'x@1.0.0.t', 'content'), { recursive: true });
    writeFileSync(join(registry, '.backups', 'uninstall', 'x@1.0.0.t', 'content', 'SKILL.md'), skillMd('x'));
    const data = client('claude-code').registry.list();
    expect(data.status === 'ok' && data.rows.map((r) => r.name)).toEqual(['demo', 'other']);
  });

  it('项目里的生效情况一并给出', () => {
    const c = client('claude-code', cwd);
    c.settings.set({ mode: 'strict', link: 'copy' });
    c.scene.add('other', { project: true });
    const data = c.registry.list();
    expect(data.status === 'ok' && rowOf(data, 'other')).toMatchObject({
      inActiveScene: true,
      agents: [{ agent: 'claude-code', state: 'copy', scope: 'project' }],
    });
  });
});

describe('列表的过滤', () => {
  it('--agent 按别名与大小写归一化', () => {
    twoAgents();
    const a = run('--agent', 'Claude', 'list');
    const b = run('--agent', 'claude-code', 'list');
    expect(a.out).toBe(b.out);
    expect(a.out).toContain('claude-code(link)');
    const data = client('codex').registry.list({ agent: 'CLAUDE' });
    expect(data.status === 'ok' && data.agents).toEqual(['claude-code']);
  });

  it('未知 Agent：业务失败，不抛出', () => {
    expect(client('claude-code').registry.list({ agent: 'nope' })).toMatchObject({ status: 'unknown-agent', agent: 'nope' });
    const r = run('--agent', 'nope', 'list');
    expect(r.code).toBe(0);
    expect(r.err).toContain('未知的 Agent: nope');
  });

  it('--scene 只列该场景选中的版本；未知场景报告并以 0 退出', () => {
    const c = client('claude-code');
    c.settings.set({ mode: 'strict', link: 'copy' });
    c.scene.create('work');
    c.scene.add('other', { scene: 'work' });
    const data = runJson('--agent', 'claude-code', 'list', '--scene', 'work');
    expect(data.rows.map((r: Row) => r.name)).toEqual(['other']);
    expect(rowOf(data, 'other')).toMatchObject({ scenes: ['work'], inActiveScene: false });

    const r = run('--agent', 'claude-code', 'list', '--scene', '不存在');
    expect(r.code).toBe(0);
    expect(r.err).toContain('场景不存在: 不存在');
    expect(runJson('--agent', 'claude-code', 'list', '--scene', '不存在')).toMatchObject({ status: 'unknown-scene', scenes: ['general', 'work'] });
  });
});

describe('原有的解析结果列表', () => {
  it('list --effective 输出三组解析结果', () => {
    const out = run('--agent', 'claude-code', 'list', '--effective').out;
    expect(out.split('\n')[0]).toBe('agent: claude-code  场景: general  模式: lenient');
    expect(out).toContain('全局技能 (2)：');
    expect(out).toContain('最终有效技能 (2)：');
    expect(runJson('--agent', 'claude-code', 'list', '--effective')).toEqual(
      JSON.parse(JSON.stringify(client('claude-code', cwd).scene.effective())),
    );
  });
});

// desktop-ui-v2 阶段 5：规格一致性检查与审查发现的问题，先写失败的测试再修。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cli } from './_cli.js';
import { buildContext } from '../src/sdk/context.js';
import { sandboxEnv, writeSkill } from './fixtures/scene-legacy/build.js';

type Res = { ok: boolean; data?: any; error?: string };
type D = (m: string, p?: Record<string, any>) => Promise<Res>;
let home: string;
let proj: string;
const saved: Record<string, string | undefined> = {};
const KEYS = ['USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR', 'SKILLS_AGENT'];

function tree(dir0: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      let isDir = false;
      try {
        isDir = statSync(p).isDirectory();
      } catch {
        out[relative(dir0, p).replace(/\\/g, '/')] = 'dangling';
        continue;
      }
      if (isDir) walk(p);
      else out[relative(dir0, p).replace(/\\/g, '/')] = readFileSync(p, 'base64');
    }
  };
  walk(dir0);
  return out;
}

async function setup(agents: string[] = ['claude-code']): Promise<D> {
  const multi = agents.length > 1;
  for (const a of agents) mkdirSync(buildContext({ agent: a, home, env: sandboxEnv(home, a) }).paths.viewDir, { recursive: true });
  mkdirSync(join(proj, '.git'), { recursive: true });
  writeSkill(join(home, '.skills-registry', 'alpha', '1.0.0'), 'alpha', '1.0.0');
  writeSkill(join(home, '.skills-registry', 'beta', '1.0.0'), 'beta', '1.0.0');
  for (const a of agents) expect(cli(['init', '--apply'], { home, cwd: proj, env: sandboxEnv(home, a) }).code).toBe(0);
  for (const [k, v] of Object.entries(sandboxEnv(home, multi ? undefined : 'claude-code'))) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  vi.resetModules();
  const d = (await import('../src/electron/api.js')).dispatch as D;
  await d('migrate.run', { apply: true });
  return d;
}

beforeEach(() => {
  for (const k of KEYS) saved[k] = process.env[k];
  home = mkdtempSync(join(tmpdir(), 'api-s5-'));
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

describe('默认是预览（审查 5）', () => {
  it('workbench.use 与 workbench.sync 不传 dryRun 时不写任何文件', async () => {
    const d = await setup();
    await d('scene.add', { name: 'work' });
    await d('scene.addSkill', { scene: 'work', skill: 'alpha' });
    const before = tree(home);
    const u = await d('workbench.use', { scene: 'work' });
    expect(u.ok).toBe(true);
    expect(u.data.dryRun).toBe(true);
    const s = await d('workbench.sync', {});
    expect(s.ok).toBe(true);
    expect(tree(home)).toEqual(before);
  });
});

describe('业务状态不被当成成功（审查 9）', () => {
  it('卸载执行时遇到仍被订阅（未 force）：ok:false，data 里带订阅信息，不删除', async () => {
    const d = await setup();
    await d('scene.addSkill', { scene: 'general', skill: 'alpha' });
    const before = tree(home);
    const r = await d('library.uninstall', { target: 'alpha@1.0.0', apply: true });
    expect(r.ok).toBe(false);
    expect(r.data.status).toBe('subscribed');
    expect(tree(home)).toEqual(before);
  });
});

describe('agent 参数白名单（审查 10）', () => {
  it('未知或带路径的 agent 名在所有带 agent 参数的方法上被拒绝，不写文件', async () => {
    const d = await setup();
    const before = tree(home);
    for (const agent of ['../evil', 'no-such-agent', 'a/b']) {
      for (const [m, p] of [
        ['health.fix', {}],
        ['health.check', {}],
        ['backups.list', {}],
        ['settings.set', { key: 'mode', value: 'strict' }],
        ['settings.get', {}],
        ['library.import', { apply: true }],
        ['scene.capture', { name: 'x', fromAgent: agent, apply: true }],
        ['agents.setPath', { facet: 'skills', path: home }],
      ] as Array<[string, Record<string, any>]>) {
        const r = await d(m, { ...p, agent, ...(m === 'scene.capture' ? {} : {}) });
        expect(r.ok, `${m} ${agent}`).toBe(false);
        expect(r.error, `${m} ${agent}`).toContain('未知的 Agent');
      }
    }
    expect(tree(home)).toEqual(before);
    expect(existsSync(join(home, '..', 'evil'))).toBe(false);
  });
});

describe('mcp.edit 不能改名（审查 17）', () => {
  it('patch 里带 name 时被忽略，库键与定义名保持一致', async () => {
    const d = await setup();
    await d('mcp.add', { def: { name: 'srv', type: 'stdio', command: 'echo' } });
    expect((await d('mcp.edit', { name: 'srv', patch: { name: 'other', description: 'x' } })).ok).toBe(true);
    const list = (await d('mcp.list')).data as any[];
    expect(list.map((m) => m.name)).toEqual(['srv']);
    expect(list[0].def.name).toBe('srv');
    expect(list[0].def.description).toBe('x');
  });
});

describe('失败原因带细节', () => {
  it('删除使用中的场景：错误文字列出使用它的 Agent 与项目', async () => {
    const d = await setup();
    await d('scene.add', { name: 'work' });
    await d('projects.add', { path: proj });
    expect((await d('workbench.use', { scene: 'work', scope: 'project', dryRun: false, projectRoot: proj })).ok).toBe(true);
    const r = await d('scene.remove', { name: 'work' });
    expect(r.ok).toBe(false);
    expect(r.error).toContain(proj);
    await d('workbench.use', { unpin: true, scope: 'project', dryRun: false, projectRoot: proj });
    await d('workbench.use', { scene: 'work', dryRun: false });
    const r2 = await d('scene.remove', { name: 'work' });
    expect(r2.ok).toBe(false);
    expect(r2.error).toContain('claude-code');
  });
});

describe('项目登记（范围条）', () => {
  it('添加不存在的目录、重复添加：被拒绝并给出原因；移除只取消登记，不动项目文件', async () => {
    const d = await setup();
    const before = tree(home);
    const miss = await d('projects.add', { path: join(home, 'nope') });
    expect(miss.ok).toBe(false);
    expect(miss.error).toContain('不存在');
    expect(tree(home)).toEqual(before);
    expect((await d('projects.add', { path: proj })).ok).toBe(true);
    const dup = await d('projects.add', { path: proj });
    expect(dup.ok).toBe(false);
    expect(dup.error).toContain('已登记');
    writeFileSync(join(proj, 'keep.txt'), 'x');
    const files = tree(proj);
    expect((await d('projects.remove', { path: proj })).ok).toBe(true);
    expect(tree(proj)).toEqual(files);
    expect((await d('projects.list')).data.projects).toEqual([]);
  });
});

describe('预览与执行一致（验收 2）', () => {
  // 把动作归成“对哪个目标做了什么类”：放置（symlink 或复制）、移除、写投影文件。
  // 预览写的是“将 symlink”，在没有符号链接权限的机器上实际会退回复制，这是预览本身无法预知的；视图备份只在真正执行时才有。
  const text = (a: any): string => (typeof a === 'string' ? a : String(a?.message ?? JSON.stringify(a)));
  const norm = (raw: string): string | undefined => {
    const t = raw.replace(/\[dry-run\] /, '').replace(/(?:将|已)(?=写入|设置)/, '');
    if (/备份/.test(t)) return undefined;
    const rm = t.match(/移除\s+(.+)$/);
    if (rm) return `remove ${rm[1].replace(/[\\/]+$/, '')}`;
    const put = t.match(/(?:symlink|copy|link)[^\n]*?\s(\S[^\n]*?)\s->\s(.+?)[\\/]*$/);
    if (put) return `put ${put[2]}`;
    return t.replace(/\d{4}-\d\d-\d\dT[\d-]+Z/g, '<ts>');
  };
  const actionsOf = (data: any): Record<string, string[]> =>
    Object.fromEntries(
      data.agents.map((g: any) => [
        g.agent,
        [
          ...(g.sync?.logs ?? []).map((l: any) => (Array.isArray(l) ? l.join(' ') : l)),
          ...(g.projection ?? []).flatMap((f: any) => (f.actions ?? []).map((a: any) => `${f.target}: ${text(a)}`)),
        ]
          .map(norm)
          .filter((x): x is string => Boolean(x))
          .sort(),
      ]),
    );

  it('预览列出的逐 Agent 动作与确认后实际的动作一致', async () => {
    const d = await setup(['claude-code', 'codex']);
    await d('scene.add', { name: 'work' });
    await d('scene.addSkill', { scene: 'work', skill: 'alpha' });
    await d('mcp.add', { def: { name: 'srv', type: 'stdio', command: 'echo' } });
    await d('scene.addMcp', { name: 'work', mcp: 'srv' });
    await d('scene.setModel', { name: 'work', tier: 'pro' });
    const preview = await d('workbench.use', { scene: 'work', dryRun: true });
    const done = await d('workbench.use', { scene: 'work', dryRun: false });
    expect(done.ok).toBe(true);
    const a = actionsOf(preview.data);
    const b = actionsOf(done.data);
    expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
    for (const k of Object.keys(a)) expect(b[k], k).toEqual(a[k]);
    expect(Object.keys(a).length).toBeGreaterThanOrEqual(2);
    expect(Object.values(a).flat().length).toBeGreaterThan(2);
  });
});

describe('一个 Agent 失败不影响其余（任务 2.1）', () => {
  it('某个 Agent 的 MCP 配置文件损坏时，该 Agent 报失败原因，其余 Agent 照常切换', async () => {
    const d = await setup(['claude-code', 'codex']);
    await d('scene.add', { name: 'work' });
    await d('scene.addSkill', { scene: 'work', skill: 'alpha' });
    await d('mcp.add', { def: { name: 'srv', type: 'stdio', command: 'echo' } });
    await d('scene.addMcp', { name: 'work', mcp: 'srv' });
    writeFileSync(join(home, '.codex', 'config.toml'), 'this is = = not toml [[[');
    const r = await d('workbench.use', { scene: 'work', dryRun: false });
    expect(r.ok).toBe(true);
    const by = Object.fromEntries(r.data.agents.map((g: any) => [g.agent, g]));
    const failed = r.data.agents.filter((g: any) => g.status === 'error' || (g.projection ?? []).some((f: any) => (f.errors ?? []).length));
    expect(failed.length).toBeGreaterThan(0);
    expect(by['claude-code'].status).toBe('ok');
    expect(existsSync(buildContext({ agent: 'claude-code', home, env: sandboxEnv(home, 'claude-code') }).paths.viewDir + '/alpha')).toBe(true);
  });
});

describe('配置损坏：页面能显示原因，健康检查仍可用（验收 3）', () => {
  it('config.toml 损坏：workbench.state 给出 ok:false 与原因；health.check 仍返回结果并标出错误项', async () => {
    const d = await setup();
    const chk0 = await d('health.check', { agent: 'claude-code' });
    const victim = chk0.data.items.find((i: any) => i.id === 'config.global').path as string;
    writeFileSync(victim, 'this is = = not toml [[[');
    const st = await d('workbench.state');
    expect(st.ok).toBe(false);
    expect(st.error!.length).toBeGreaterThan(5);
    const chk = await d('health.check', { agent: 'claude-code' });
    expect(chk.ok).toBe(true);
    expect(chk.data.items.find((i: any) => i.id === 'config.global').level).toBe('error');
    expect((await d('backups.list', { agent: 'claude-code' })).ok).toBe(true);
  });
});

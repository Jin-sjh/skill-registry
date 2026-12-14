// scene-model 任务 4.4：use 与 sync 改用新模型（规格 scene-activation）。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { saveProjectConfig } from '../src/config.js';
import { buildContext } from '../src/sdk/context.js';
import { readAgentConfig } from '../src/scenes/agent-config.js';
import { updateWorkbench, workbenchPath } from '../src/scenes/store.js';
import { cli } from './_cli.js';
import { buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function tree(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(root, p)] = readFileSync(p, 'base64');
    }
  };
  walk(root);
  return out;
}

// multi-diff：workbuddy、claude-code 当前为 work，codex 为 general；三个视图都已同步过（有 .skills.lock）。
function setup(migrated = true) {
  const home = mkdtempSync(join(tmpdir(), 'su-'));
  dirs.push(home);
  const fx = buildFixture('multi-diff', home);
  const run = (agent: string | undefined, ...args: string[]) => cli(args, { home, cwd: fx.project, env: sandboxEnv(home, agent) });
  if (migrated) expect(run('workbuddy', 'migrate', '--apply').code).toBe(0);
  const ctx = (agent: string) => buildContext({ agent, home, env: sandboxEnv(home) });
  const view = (agent: string) => (existsSync(ctx(agent).paths.viewDir) ? readdirSync(ctx(agent).paths.viewDir).filter((n) => !n.startsWith('.')).sort() : []);
  const active = (agent: string) => {
    const f = readAgentConfig(ctx(agent).paths.configFile);
    return f.kind === 'v2' ? f.config.active_scene : undefined;
  };
  return { home, project: fx.project, run, ctx, view, active };
}

describe('use：场景不存在', () => {
  it('报 scene-missing 与创建提示，配置、视图都不变', () => {
    const { home, run } = setup();
    const before = tree(home);
    const r = run(undefined, 'use', 'nope');
    expect(r.code).toBe(0);
    expect(r.err).toContain('场景 nope 不存在');
    expect(r.err).toContain('skills scene add nope');
    expect(tree(home)).toEqual(before);
  });

  it('未迁移时也不迁移、不写', () => {
    const { home, run } = setup(false);
    const before = tree(home);
    expect(JSON.parse(run(undefined, 'use', 'nope', '--keep', '--json').out).data).toMatchObject({ status: 'scene-missing' });
    expect(tree(home)).toEqual(before);
  });
});

describe('use：作用对象', () => {
  it('不显式指定 Agent 时切换全部检测到的 Agent，结果按 Agent 分组', () => {
    const { run, active, view } = setup();
    const data = JSON.parse(run(undefined, 'use', 'work', '--json').out).data;
    expect(data.status).toBe('ok');
    expect(data.agents.map((g: { agent: string; status: string }) => [g.agent, g.status])).toEqual([
      ['workbuddy', 'ok'],
      ['claude-code', 'ok'],
      ['codex', 'ok'],
    ]);
    expect(['workbuddy', 'claude-code', 'codex'].map(active)).toEqual(['work', 'work', 'work']);
    expect(view('codex')).toEqual(['demo-beta', 'demo-gamma']); // codex 对 work 有覆盖
    expect(view('workbuddy')).toEqual(['demo-alpha', 'demo-beta']);
  });

  it('显式 Agent 时只作用于它；文字输出不带分组标题', () => {
    const { run, active } = setup();
    const r = run('codex', 'use', 'work');
    expect(active('codex')).toBe('work');
    expect(active('claude-code')).toBe('work');
    expect(r.out).not.toContain('== codex');
    expect(r.out).toContain('已切换到场景 work');
  });

  it('多 Agent 时文字输出逐 Agent 一段', () => {
    const { run } = setup();
    const r = run(undefined, 'use', 'general');
    expect(r.out).toContain('== workbuddy ==');
    expect(r.out).toContain('== codex ==');
  });
});

describe('use：默认收窄', () => {
  // 迁移把空的 general 展开成了全部技能，这里另建只含 demo-alpha 的场景 solo
  const withSolo = (home: string) =>
    updateWorkbench(workbenchPath(home), (w) => void (w.scenes.solo = { skills: ['demo-alpha'], mcp: [], extra: {} }));

  it('移除锁里记录过、不在新结果里的条目并先备份；手放的保留', () => {
    const { home, run, view, ctx } = setup();
    withSolo(home);
    const v = ctx('workbuddy').paths.viewDir;
    mkdirSync(join(v, 'hand'), { recursive: true });
    writeFileSync(join(v, 'hand', 'SKILL.md'), '# hand');
    const r = run('workbuddy', 'use', 'solo');
    expect(view('workbuddy')).toEqual(['demo-alpha', 'hand']);
    expect(r.out).toContain(`已移除 ${join(v, 'demo-beta')}`);
    expect(r.out).toContain('已备份全局视图');
    expect(JSON.stringify(JSON.parse(run('workbuddy', 'restore', '--json').out).data)).toContain('skills.bak');
  });

  it('--keep 不移除', () => {
    const { home, run, view } = setup();
    withSolo(home);
    run('workbuddy', 'use', 'solo', '--keep');
    expect(view('workbuddy')).toEqual(['demo-alpha', 'demo-beta']);
  });

  it('--dry-run 只输出动作，不写任何文件', () => {
    const { home, run } = setup();
    withSolo(home);
    const before = tree(home);
    const r = run(undefined, 'use', 'solo', '--dry-run');
    expect(r.out).toContain('[dry-run] 将移除');
    expect(tree(home)).toEqual(before);
  });

  it('空场景什么都不含（新模型的语义）', () => {
    const { home, run, view } = setup();
    updateWorkbench(workbenchPath(home), (w) => void (w.scenes.empty = { skills: [], mcp: [], extra: {} }));
    run('workbuddy', 'use', 'empty');
    expect(view('workbuddy')).toEqual([]);
  });
});

describe('use：MCP 投影', () => {
  it('场景启用的 MCP 写入用户级文件；切到没有 MCP 的场景时移除受管 server，手写 server 保留', () => {
    const { home, run, ctx } = setup();
    updateWorkbench(workbenchPath(home), (w) => {
      w.mcp.search = { name: 'search', type: 'stdio', command: 'npx', args: ['-y', 'mcp-search'] };
      w.scenes.work.mcp = ['search'];
    });
    const target = ctx('claude-code').profile.mcpConfigPaths!.user;
    mkdirSync(join(target, '..'), { recursive: true });
    writeFileSync(target, JSON.stringify({ mcpServers: { mine: { command: 'x' } } }));
    run('claude-code', 'use', 'work');
    expect(Object.keys(JSON.parse(readFileSync(target, 'utf8')).mcpServers).sort()).toEqual(['mine', 'search']);
    run('claude-code', 'use', 'general');
    expect(Object.keys(JSON.parse(readFileSync(target, 'utf8')).mcpServers)).toEqual(['mine']);
  });

  it('场景没有 MCP、目标也没有受管条目时不写投影记录', () => {
    const { run, ctx } = setup();
    run('claude-code', 'use', 'general');
    expect(existsSync(ctx('claude-code').paths.harnessLockFile)).toBe(false);
  });
});

describe('use：未固定的已登记项目', () => {
  it('提示跟随全局、进入项目后运行 sync；不同步它们的项目视图', () => {
    const { home, run } = setup();
    const p1 = join(home, 'p1');
    const p2 = join(home, 'p2');
    for (const p of [p1, p2]) saveProjectConfig(p, { inherit_global: true, scenes: { general: { project: ['demo-gamma'] } } });
    updateWorkbench(workbenchPath(home), (w) => void w.projects.push({ path: p1 }, { path: p2 }));
    const before = [tree(p1), tree(p2)];
    const r = run('workbuddy', 'use', 'general');
    expect(r.out).toContain('2 个已登记项目未固定场景，跟随全局');
    expect(r.out).toContain('skills sync');
    expect([tree(p1), tree(p2)]).toEqual(before);
  });
});

describe('sync', () => {
  it('已迁移时作用于全部检测到的 Agent；默认不删除视图条目', () => {
    const { run, view, ctx } = setup();
    const v = ctx('workbuddy').paths.viewDir;
    mkdirSync(join(v, 'extra'), { recursive: true });
    writeFileSync(join(v, 'extra', 'SKILL.md'), '# extra');
    const data = JSON.parse(run(undefined, 'sync', '--json').out).data;
    expect(data.agents.map((g: { agent: string }) => g.agent)).toEqual(['workbuddy', 'claude-code', 'codex']);
    expect(view('workbuddy')).toEqual(['demo-alpha', 'demo-beta', 'extra']);
  });

  it('不投影 MCP', () => {
    const { home, run, ctx } = setup();
    updateWorkbench(workbenchPath(home), (w) => {
      w.mcp.search = { name: 'search', type: 'stdio', command: 'npx' };
      w.scenes.work.mcp = ['search'];
    });
    run('claude-code', 'sync');
    expect(existsSync(ctx('claude-code').profile.mcpConfigPaths!.user)).toBe(false);
  });

  it('--prune 照旧删除解析结果外的技能项', () => {
    const { run, view, ctx } = setup();
    const v = ctx('workbuddy').paths.viewDir;
    mkdirSync(join(v, 'extra'), { recursive: true });
    writeFileSync(join(v, 'extra', 'SKILL.md'), '# extra');
    run('workbuddy', 'sync', '--prune');
    expect(view('workbuddy')).toEqual(['demo-alpha', 'demo-beta']);
  });
});

// scene-model 任务 7.8：C3–C5 的“尚未迁移时旧路径不变”改为自动迁移后走新模型；应急开关 SKILLS_NO_MIGRATE 时不迁移
describe('尚未迁移：自动迁移', () => {
  it('use 先迁移再按新模型激活（多 Agent）', () => {
    const { home, run } = setup(false);
    const r = run('workbuddy', 'use', 'general');
    expect(r.code).toBe(0);
    expect(existsSync(workbenchPath(home))).toBe(true);
    expect(r.out).not.toContain('已切换到统一场景');
  });

  it('SKILLS_NO_MIGRATE=1：use 返回 migration-required，不写', () => {
    const { home } = setup(false);
    const before = tree(home);
    const r = cli(['use', 'general', '--keep'], { home, cwd: home, env: { ...sandboxEnv(home, 'workbuddy'), SKILLS_NO_MIGRATE: '1' } });
    expect(r.err).toContain('skills migrate --apply');
    expect(tree(home)).toEqual(before);
  });
});

// 审查意见 6：项目锁只有一份，多 Agent 逐个收窄时后面的 Agent 不能看到前面已改写的锁
describe('use --scope project：多 Agent 按同一份锁收窄', () => {
  it('从场景 a 换到场景 b 后，所有 Agent 的项目视图都不再含 a 的技能', () => {
    const { run, project } = setup();
    expect(run(undefined, 'scene', 'add', 'sa').code).toBe(0);
    expect(run(undefined, 'scene', 'add', 'sb').code).toBe(0);
    expect(run('workbuddy', 'add', 'demo-alpha', '--scene', 'sa').code).toBe(0);
    expect(run('workbuddy', 'add', 'demo-beta', '--scene', 'sb').code).toBe(0);
    const views = ['.workbuddy', '.claude', '.codex'].map((d) => join(project, d, 'skills'));
    const names = (v: string) => (existsSync(v) ? readdirSync(v).filter((n) => !n.startsWith('.')).sort() : []);
    expect(run(undefined, 'use', 'sa', '--scope', 'project').code).toBe(0);
    expect(views.map(names)).toEqual([['demo-alpha'], ['demo-alpha'], ['demo-alpha']]);
    expect(run(undefined, 'use', 'sb', '--scope', 'project').code).toBe(0);
    expect(views.map(names)).toEqual([['demo-beta'], ['demo-beta'], ['demo-beta']]);
  });
});

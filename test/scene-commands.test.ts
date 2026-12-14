// scene-model 任务 4.1：scene 命令族（规格 scene-management）。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadProjectConfig, saveProjectConfig } from '../src/config.js';
import { buildContext } from '../src/sdk/context.js';
import { readAgentConfig } from '../src/scenes/agent-config.js';
import { readWorkbench, updateWorkbench, workbenchPath } from '../src/scenes/store.js';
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

// multi-diff：workbuddy、claude-code 当前为 work，codex 为 general；claude-code 与 codex 对 work 有技能覆盖。
function setup(migrated = true) {
  const home = mkdtempSync(join(tmpdir(), 'sc-'));
  dirs.push(home);
  const fx = buildFixture('multi-diff', home);
  const run = (agent: string | undefined, ...args: string[]) => cli(args, { home, cwd: fx.project, env: sandboxEnv(home, agent) });
  if (migrated) expect(run('workbuddy', 'migrate', '--apply').code).toBe(0);
  const cfg = (agent: string) => {
    const f = readAgentConfig(buildContext({ agent, home, env: sandboxEnv(home) }).paths.configFile);
    if (f.kind !== 'v2') throw new Error('未迁移');
    return f.config;
  };
  const wb = () => readWorkbench(workbenchPath(home))!;
  return { home, project: fx.project, run, cfg, wb };
}

describe('尚未迁移', () => {
  // scene-model 任务 7.8：写入命令自动迁移（C3–C5 时返回 migration-required）；应急开关下仍返回 migration-required
  it('scene list 用内存迁移结果，提示写到标准错误，零写入；写入命令先迁移再写', () => {
    const { home, run } = setup(false);
    const before = tree(home);
    const r = run('workbuddy', 'scene', 'list');
    expect(r.out).toContain('work');
    expect(r.err).toContain('skills migrate');
    expect(tree(home)).toEqual(before);
    const off = cli(['scene', 'add', 'review'], { home, cwd: home, env: { ...sandboxEnv(home, 'workbuddy'), SKILLS_NO_MIGRATE: '1' } });
    expect(off.err).toContain('skills migrate --apply');
    expect(tree(home)).toEqual(before);
    const w = run('workbuddy', 'scene', 'add', 'review');
    expect(w.code).toBe(0);
    expect(w.out).toContain('已新建场景 review');
    expect(existsSync(workbenchPath(home))).toBe(true);
  });

  it('写入命令的校验先于迁移：名字不合法时报名字问题', () => {
    const { run } = setup(false);
    expect(JSON.parse(run('workbuddy', 'scene', 'add', 'a/b', '--json').out).data).toMatchObject({ status: 'invalid-name' });
  });
});

describe('场景定义跨 Agent 共享', () => {
  it('一个 Agent 新建的场景，另一个 Agent 也能看到', () => {
    const { run } = setup();
    expect(run('claude-code', 'scene', 'add', 'review').out).toContain('已新建场景 review');
    expect(run('codex', 'scene', 'list').out).toContain('review');
  });

  it('list 标出当前场景与有覆盖的 Agent', () => {
    const { run } = setup();
    const data = JSON.parse(run('codex', 'scene', 'list', '--json').out).data;
    expect(data.active).toBe('general');
    const work = data.scenes.find((s: { name: string }) => s.name === 'work');
    expect(work).toMatchObject({ activeFor: ['workbuddy', 'claude-code'], overriddenBy: ['claude-code', 'codex'] });
  });

  it('show：共享定义、各 Agent 覆盖、本 Agent 生效内容，预留面标“未实现”且原样保留', () => {
    const { home, run, wb } = setup();
    updateWorkbench(workbenchPath(home), (w) => {
      w.scenes.work.extra.instructions = 'AGENTS.md';
      w.mcp.search = { name: 'search', type: 'stdio', command: 'npx' };
    });
    const r = run('codex', 'scene', 'show', 'work');
    expect(r.out).toContain('codex 的覆盖');
    expect(r.out).toContain('instructions：未实现（已有内容，原样保留）');
    expect(r.out).toContain('knowledge：未实现');
    const data = JSON.parse(run('codex', 'scene', 'show', 'work', '--json').out).data;
    expect(data.effective.skills).toEqual(['demo-beta', 'demo-gamma']);
    run('codex', 'scene', 'add-mcp', 'work', 'search');
    expect(wb().scenes.work.extra.instructions).toBe('AGENTS.md');
    expect(run('codex', 'scene', 'show', 'nope').err).toContain('不存在');
  });
});

describe('add / remove / rename', () => {
  it('add --from 复制共享定义，不复制覆盖；目标已存在或源不存在时不写', () => {
    const { home, run, wb, cfg } = setup();
    updateWorkbench(workbenchPath(home), (w) => {
      w.mcp.search = { name: 'search', type: 'stdio', command: 'npx' };
      w.scenes.work.mcp = ['search'];
    });
    run('workbuddy', 'scene', 'add', 'work2', '--from', 'work');
    expect(wb().scenes.work2).toMatchObject({ skills: ['demo-alpha', 'demo-beta'], mcp: ['search'] });
    expect(cfg('claude-code').overrides.work2).toBeUndefined();
    const before = tree(home);
    expect(JSON.parse(run('workbuddy', 'scene', 'add', 'work2', '--json').out).data).toMatchObject({ status: 'scene-exists' });
    expect(JSON.parse(run('workbuddy', 'scene', 'add', 'x', '--from', 'nope', '--json').out).data).toMatchObject({ status: 'scene-missing' });
    expect(tree(home)).toEqual(before);
  });

  it('名字规则：含双引号可以且能读回；含斜杠拒绝', () => {
    const { home, run } = setup();
    run('workbuddy', 'scene', 'add', 'a"b');
    expect(JSON.parse(run('workbuddy', 'scene', 'list', '--json').out).data.scenes.map((s: { name: string }) => s.name)).toContain('a"b');
    const before = tree(home);
    expect(run('workbuddy', 'scene', 'add', 'a/b').err).toContain('场景名不合法');
    expect(tree(home)).toEqual(before);
  });

  it('remove：general 不能删；仍是当前场景时拒绝并列出；未被使用的删除并清掉各 Agent 的覆盖', () => {
    const { home, run, wb, cfg } = setup();
    const before = tree(home);
    expect(run('workbuddy', 'scene', 'remove', 'general').err).toContain('不能删除');
    const inUse = run('workbuddy', 'scene', 'remove', 'work');
    expect(inUse.err).toContain('workbuddy 的当前场景');
    expect(inUse.err).toContain('claude-code 的当前场景');
    expect(tree(home)).toEqual(before);
    run('claude-code', 'scene', 'add', 'tmp');
    expect(run('workbuddy', 'scene', 'remove', 'tmp').out).toContain('已删除场景 tmp');
    expect(wb().scenes.tmp).toBeUndefined();
    expect(cfg('codex').overrides.tmp).toBeUndefined();
  });

  it('remove：已登记项目固定的场景拒绝', () => {
    const { home, project, run } = setup();
    run('workbuddy', 'scene', 'add', 'review');
    saveProjectConfig(project, { inherit_global: true, scene: 'review', scenes: {} });
    updateWorkbench(workbenchPath(home), (w) => void w.projects.push({ path: project }));
    expect(run('workbuddy', 'scene', 'remove', 'review').err).toContain(`项目 ${project} 固定的场景`);
  });

  it('rename：改写各 Agent 的当前场景与覆盖、已登记项目的固定与追加键、harness 别名；general 不能改名', () => {
    const { home, project, run, wb, cfg } = setup();
    saveProjectConfig(project, { inherit_global: true, scene: 'work', scenes: { work: { project: ['demo-gamma'] } } });
    updateWorkbench(workbenchPath(home), (w) => {
      w.projects.push({ path: project });
      w.harnessAliases.old = 'work';
    });
    const r = run('workbuddy', 'scene', 'rename', 'work', 'dev');
    expect(r.out).toContain('未登记的项目无法检查');
    expect(Object.keys(wb().scenes)).toEqual(['general', 'work'.replace('work', 'dev')]);
    expect(wb().harnessAliases).toEqual({ old: 'dev' });
    expect(cfg('workbuddy').active_scene).toBe('dev');
    expect(cfg('claude-code').active_scene).toBe('dev');
    expect(cfg('claude-code').overrides).toEqual({ dev: { skills: ['demo-alpha'] } });
    expect(cfg('codex').active_scene).toBe('general');
    expect(loadProjectConfig(project)).toMatchObject({ scene: 'dev', scenes: { dev: { project: ['demo-gamma'] } } });
    expect(run('workbuddy', 'scene', 'rename', 'general', 'x').err).toContain('不能删除或改名');
    expect(JSON.parse(run('workbuddy', 'scene', 'rename', 'dev', 'general', '--json').out).data).toMatchObject({ status: 'general-protected' });
  });
});

describe('set-model / add-mcp / remove-mcp', () => {
  it('set-model：非法档位拒绝；共享定义写档位；--override 只写本 Agent 的覆盖', () => {
    const { home, run, wb, cfg } = setup();
    const before = tree(home);
    expect(run('workbuddy', 'scene', 'set-model', 'work', '--tier', 'huge').err).toContain('档位不合法');
    expect(tree(home)).toEqual(before);
    run('workbuddy', 'scene', 'set-model', 'work', '--tier', 'pro');
    expect(wb().scenes.work.model).toEqual({ tier: 'pro' });
    run('codex', 'scene', 'set-model', 'work', '--tier', 'lite', '--override');
    expect(cfg('codex').overrides.work).toEqual({ skills: ['demo-beta', 'demo-gamma'], model: { tier: 'lite' } });
    expect(wb().scenes.work.model).toEqual({ tier: 'pro' });
  });

  it('add-mcp：定义库没有时拒绝；启用；重复启用拒绝；remove-mcp 未启用时拒绝；--override 以本 Agent 生效列表为基础', () => {
    const { home, run, wb, cfg } = setup();
    expect(run('workbuddy', 'scene', 'add-mcp', 'work', 'search').err).toContain('MCP 定义库中没有 search');
    updateWorkbench(workbenchPath(home), (w) => {
      w.mcp.search = { name: 'search', type: 'stdio', command: 'npx' };
      w.mcp.db = { name: 'db', type: 'stdio', command: 'uvx' };
    });
    run('workbuddy', 'scene', 'add-mcp', 'work', 'search');
    expect(wb().scenes.work.mcp).toEqual(['search']);
    expect(JSON.parse(run('workbuddy', 'scene', 'add-mcp', 'work', 'search', '--json').out).data).toMatchObject({ status: 'mcp-already' });
    expect(JSON.parse(run('workbuddy', 'scene', 'remove-mcp', 'work', 'db', '--json').out).data).toMatchObject({ status: 'mcp-not-enabled' });
    run('codex', 'scene', 'add-mcp', 'work', 'db', '--override');
    expect(cfg('codex').overrides.work.mcp).toEqual(['search', 'db']);
    expect(wb().scenes.work.mcp).toEqual(['search']);
    run('workbuddy', 'scene', 'remove-mcp', 'work', 'search');
    expect(wb().scenes.work.mcp).toEqual([]);
  });

  it('--override 要求本 Agent 已纳入场景模型', () => {
    const { home, run } = setup();
    mkdirSync(join(home, '.gemini'), { recursive: true }); // 检测到但未纳入；写命令会增量纳入
    const r = JSON.parse(run('gemini', 'scene', 'set-model', 'work', '--tier', 'pro', '--override', '--json').out).data;
    expect(r).toMatchObject({ status: 'ok', override: true });
  });
});

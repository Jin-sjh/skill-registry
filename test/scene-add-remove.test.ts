// scene-model 任务 4.6：add、remove 的校验与覆盖提示（规格 scene-activation“add 先校验”“remove 对未订阅项明确提示”
// “sync、add、remove 默认不收窄”，scene-management“覆盖”）。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadProjectConfig } from '../src/config.js';
import { buildContext } from '../src/sdk/context.js';
import { readAgentConfig } from '../src/scenes/agent-config.js';
import { readWorkbench, workbenchPath } from '../src/scenes/store.js';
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

// multi-diff：注册表 demo-alpha、demo-beta、demo-gamma 各 1.0.0；workbuddy、claude-code 当前 work，codex 当前 general；
// 迁移后共享 work = demo-alpha, demo-beta，claude-code 与 codex 对 work 有技能覆盖。
function setup(migrated = true) {
  const home = mkdtempSync(join(tmpdir(), 'sa-'));
  dirs.push(home);
  const fx = buildFixture('multi-diff', home);
  const run = (agent: string | undefined, ...args: string[]) => cli(args, { home, cwd: fx.project, env: sandboxEnv(home, agent) });
  if (migrated) expect(run('workbuddy', 'migrate', '--apply').code).toBe(0);
  const ctx = (agent: string) => buildContext({ agent, home, env: sandboxEnv(home) });
  const cfg = (agent: string) => {
    const f = readAgentConfig(ctx(agent).paths.configFile);
    if (f.kind !== 'v2') throw new Error('未迁移');
    return f.config;
  };
  const wb = () => readWorkbench(workbenchPath(home))!;
  const data = (agent: string | undefined, ...args: string[]) => JSON.parse(run(agent, ...args, '--json').out).data;
  return { home, project: fx.project, run, ctx, cfg, wb, data };
}

describe('add 先校验：失败时配置逐字节不变', () => {
  it('技能不存在', () => {
    const { home, run } = setup();
    const before = tree(home);
    const r = run('workbuddy', 'add', 'nope', '--scene', 'work');
    expect(r.err).toContain('注册表中没有 nope');
    expect(tree(home)).toEqual(before);
  });

  it('版本范围无匹配', () => {
    const { home, run } = setup();
    const before = tree(home);
    expect(run('workbuddy', 'add', 'demo-gamma@^2', '--scene', 'work').err).toContain('没有满足 ^2 的版本');
    expect(tree(home)).toEqual(before);
  });

  it('场景不存在：报告，不新建场景', () => {
    const { home, run, wb } = setup();
    const before = tree(home);
    expect(run('workbuddy', 'add', 'demo-gamma', '--scene', 'nope').err).toContain('场景 nope 不存在');
    expect(wb().scenes.nope).toBeUndefined();
    expect(tree(home)).toEqual(before);
  });

  // scene-model 任务 7.8：校验通过后自动迁移（C3–C5 时返回 migration-required）
  it('未迁移时：先在内存迁移结果上校验，失败时不迁移、不写；通过后迁移并写入', () => {
    const { home, data } = setup(false);
    const before = tree(home);
    expect(data('claude-code', 'add', 'nope', '--scene', 'work', '--override')).toMatchObject({ status: 'skill-missing' });
    expect(tree(home)).toEqual(before);
    expect(data('claude-code', 'add', 'demo-gamma', '--scene', 'work', '--override')).toMatchObject({ status: 'ok' });
    expect(existsSync(workbenchPath(home))).toBe(true);
  });
});

describe('add：场景缺省', () => {
  it('多 Agent 当前场景不同时要求 --scene，不写', () => {
    const { home, run } = setup();
    const before = tree(home);
    const r = run(undefined, 'add', 'demo-gamma');
    expect(r.err).toContain('--scene');
    expect(r.err).toContain('codex: general');
    expect(tree(home)).toEqual(before);
  });

  it('显式 Agent 时用它的当前场景', () => {
    const { data } = setup();
    expect(data('codex', 'add', 'demo-alpha')).toMatchObject({ status: 'ok', scene: 'general' });
  });
});

describe('add / remove：共享定义与覆盖', () => {
  it('改共享定义；有技能覆盖的 Agent 被标出', () => {
    const { run, wb } = setup();
    const r = run('workbuddy', 'add', 'demo-gamma', '--scene', 'work');
    expect(wb().scenes.work.skills).toEqual(['demo-alpha', 'demo-beta', 'demo-gamma']);
    expect(r.out).toContain('已添加 demo-gamma 到场景 work');
    expect(r.out).toContain('claude-code、codex 对场景 work 有技能覆盖，此次修改对它们不生效');
  });

  it('--override 只改显式 Agent 的覆盖', () => {
    const { cfg, wb, data } = setup();
    expect(data('claude-code', 'add', 'demo-gamma', '--scene', 'work', '--override')).toMatchObject({ status: 'ok', override: true });
    expect(cfg('claude-code').overrides.work.skills).toEqual(['demo-alpha', 'demo-gamma']);
    expect(wb().scenes.work.skills).toEqual(['demo-alpha', 'demo-beta']);
  });

  it('--override 需要显式指定 Agent', () => {
    const { home, run } = setup();
    const before = tree(home);
    expect(run(undefined, 'add', 'demo-gamma', '--scene', 'work', '--override').err).toContain('--agent');
    expect(tree(home)).toEqual(before);
  });

  it('--project 写入项目追加（以场景为键）', () => {
    const { project, data } = setup();
    expect(data('workbuddy', 'add', 'demo-gamma', '--project')).toMatchObject({ status: 'ok', scope: 'project', scene: 'work' });
    expect(loadProjectConfig(project).scenes.work.project).toEqual(['demo-gamma']);
  });

  it('remove：未订阅时提示且不写；已订阅时从共享定义移除', () => {
    const { home, run, wb } = setup();
    const before = tree(home);
    expect(run('workbuddy', 'remove', 'demo-gamma', '--scene', 'work').err).toContain('demo-gamma 不在场景 work 的订阅里');
    expect(tree(home)).toEqual(before);
    run('workbuddy', 'remove', 'demo-beta', '--scene', 'work');
    expect(wb().scenes.work.skills).toEqual(['demo-alpha']);
  });

  it('remove --override：按该 Agent 生效的列表判断是否订阅', () => {
    const { cfg, data } = setup();
    expect(data('codex', 'remove', 'demo-alpha', '--scene', 'work', '--override')).toMatchObject({ status: 'not-subscribed' });
    expect(data('codex', 'remove', 'demo-gamma', '--scene', 'work', '--override')).toMatchObject({ status: 'ok' });
    expect(cfg('codex').overrides.work.skills).toEqual(['demo-beta']);
  });
});

describe('add / remove 不删除视图条目', () => {
  it('视图中不在解析结果里的技能保留', () => {
    const { run, ctx } = setup();
    const v = ctx('workbuddy').paths.viewDir;
    mkdirSync(join(v, 'extra'), { recursive: true });
    writeFileSync(join(v, 'extra', 'SKILL.md'), '# extra');
    run('workbuddy', 'remove', 'demo-beta', '--scene', 'work');
    expect(readdirSync(v).sort()).toEqual(expect.arrayContaining(['demo-beta', 'extra']));
    run('workbuddy', 'add', 'demo-gamma', '--scene', 'work');
    expect(readdirSync(v)).toEqual(expect.arrayContaining(['demo-beta', 'extra']));
  });
});

// scene-model 任务 4.5：范围、项目固定与项目登记表（规格 scene-activation“范围”“项目视图的内容”“项目登记表”）。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadProjectConfig, projectConfigPath, saveProjectConfig } from '../src/config.js';
import { createClient } from '../src/sdk/client.js';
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

// multi-diff 迁移后：work = demo-alpha, demo-beta（共享）；另建 review = demo-gamma。项目目录有 .git，没有 .skills.toml。
function setup(migrated = true) {
  const home = mkdtempSync(join(tmpdir(), 'ss-'));
  dirs.push(home);
  const fx = buildFixture('multi-diff', home);
  const project = fx.project;
  const run = (agent: string | undefined, cwd: string, ...args: string[]) => cli(args, { home, cwd, env: sandboxEnv(home, agent) });
  if (migrated) {
    expect(run('workbuddy', home, 'migrate', '--apply').code).toBe(0);
    updateWorkbench(workbenchPath(home), (w) => void (w.scenes.review = { skills: ['demo-gamma'], mcp: [], extra: {} }));
  }
  const ctx = (agent: string, root?: string) => buildContext({ agent, home, env: sandboxEnv(home), projectRoot: root });
  const listDir = (d: string) => (existsSync(d) ? readdirSync(d).filter((n) => !n.startsWith('.')).sort() : []);
  const projectView = (agent: string) => listDir(join(project, ctx(agent).paths.projectViewName, 'skills'));
  return { home, project, run, ctx, listDir, projectView };
}

describe('use --scope project', () => {
  it('写 scene、创建 .skills.toml（inherit_global = true）、登记项目；同步项目视图；不改 Agent 的当前场景', () => {
    const { home, project, run, ctx, projectView } = setup();
    const r = run('workbuddy', project, 'use', 'review', '--scope', 'project');
    expect(r.code).toBe(0);
    expect(loadProjectConfig(project)).toMatchObject({ inherit_global: true, scene: 'review' });
    expect(readWorkbench(workbenchPath(home))!.projects).toEqual([{ path: project }]);
    expect(projectView('workbuddy')).toEqual(['demo-gamma']);
    const f = readAgentConfig(ctx('workbuddy').paths.configFile);
    expect(f.kind === 'v2' && f.config.active_scene).toBe('work');
    expect(r.out).toContain(`已把项目固定到场景 review`);
  });

  it('MCP 写入项目级文件，用户级文件不变', () => {
    const { home, project, run, ctx } = setup();
    updateWorkbench(workbenchPath(home), (w) => {
      w.mcp.search = { name: 'search', type: 'stdio', command: 'npx' };
      w.scenes.review.mcp = ['search'];
    });
    run('claude-code', project, 'use', 'review', '--scope', 'project');
    const p = ctx('claude-code').profile.mcpConfigPaths!;
    expect(Object.keys(JSON.parse(readFileSync(join(project, p.project), 'utf8')).mcpServers)).toEqual(['search']);
    expect(existsSync(p.user)).toBe(false);
  });

  it('不在项目中时报业务失败，不写', () => {
    const { home, run } = setup();
    const outside = join(home, 'nowhere');
    mkdirSync(outside, { recursive: true });
    const before = tree(home);
    const r = run('workbuddy', outside, 'use', 'review', '--scope', 'project');
    expect(r.code).toBe(0);
    expect(r.err).toContain('当前目录未识别到项目根目录');
    expect(tree(home)).toEqual(before);
  });

  it('--dry-run 不写', () => {
    const { home, project, run } = setup();
    const before = [tree(home), tree(project)];
    const r = run('workbuddy', project, 'use', 'review', '--scope', 'project', '--dry-run');
    expect(r.out).toContain('[dry-run]');
    expect([tree(home), tree(project)]).toEqual(before);
  });

  it('--scope 只接受 global 与 project', () => {
    const { run, project } = setup();
    expect(run('workbuddy', project, 'use', 'review', '--scope', 'team').err).toContain('--scope');
  });
});

describe('项目视图的内容', () => {
  it('未固定：项目视图只有以当前场景为键的追加', () => {
    const { project, run, projectView } = setup();
    saveProjectConfig(project, { inherit_global: true, scenes: { work: { project: ['demo-gamma'] } } });
    run('workbuddy', project, 'sync');
    expect(projectView('workbuddy')).toEqual(['demo-gamma']);
  });

  it('固定后：固定场景的技能 + 以固定场景为键的追加；全局切换不改变它', () => {
    const { project, run, projectView } = setup();
    saveProjectConfig(project, { inherit_global: true, scenes: { review: { project: ['demo-alpha'] }, work: { project: ['demo-beta'] } } });
    run('workbuddy', project, 'use', 'review', '--scope', 'project');
    expect(projectView('workbuddy')).toEqual(['demo-alpha', 'demo-gamma']);
    run('workbuddy', project, 'use', 'general');
    run('workbuddy', project, 'sync');
    expect(projectView('workbuddy')).toEqual(['demo-alpha', 'demo-gamma']);
  });

  it('--unpin：删除 scene，项目视图回到只有追加（按锁收窄）', () => {
    const { project, run, projectView } = setup();
    saveProjectConfig(project, { inherit_global: true, scenes: { work: { project: ['demo-beta'] } } });
    run('workbuddy', project, 'use', 'review', '--scope', 'project');
    expect(projectView('workbuddy')).toEqual(['demo-gamma']);
    const r = run('workbuddy', project, 'use', '--scope', 'project', '--unpin');
    expect(r.out).toContain('已取消项目的场景固定');
    expect(loadProjectConfig(project).scene).toBeUndefined();
    expect(readFileSync(projectConfigPath(project), 'utf8')).not.toContain('scene =');
    expect(projectView('workbuddy')).toEqual(['demo-beta']);
  });

  it('--unpin 只能与 --scope project 一起用', () => {
    const { project, run } = setup();
    expect(run('workbuddy', project, 'use', '--unpin').err).toContain('--scope project');
  });
});

describe('SDK projects 分组', () => {
  it('列出、添加、移除；失效路径标出且不自动删除', () => {
    const { home, project } = setup();
    const c = createClient({ agent: 'workbuddy', home, env: sandboxEnv(home) });
    const gone = join(home, 'gone');
    mkdirSync(gone);
    expect(c.projects.add(project)).toMatchObject({ status: 'ok', path: project });
    expect(c.projects.add(gone)).toMatchObject({ status: 'ok' });
    expect(c.projects.add(project)).toMatchObject({ status: 'already-registered' });
    rmSync(gone, { recursive: true });
    expect(c.projects.list()).toMatchObject({
      status: 'ok',
      projects: [
        { path: project, exists: true },
        { path: gone, exists: false },
      ],
    });
    expect(c.projects.list().projects).toHaveLength(2);
    expect(c.projects.remove(gone)).toMatchObject({ status: 'ok' });
    expect(c.projects.remove(gone)).toMatchObject({ status: 'not-registered' });
    expect(c.projects.add(join(home, 'never'))).toMatchObject({ status: 'path-missing' });
  });

  it('列出固定的场景', () => {
    const { home, project, run } = setup();
    run('workbuddy', project, 'use', 'review', '--scope', 'project');
    const c = createClient({ agent: 'workbuddy', home, env: sandboxEnv(home) });
    expect(c.projects.list().projects).toEqual([{ path: project, exists: true, pinned: 'review' }]);
  });

  it('未迁移时写入返回 migration-required，不写', () => {
    const { home, project } = setup(false);
    const before = tree(home);
    const c = createClient({ agent: 'workbuddy', home, env: sandboxEnv(home) });
    expect(c.projects.add(project)).toMatchObject({ status: 'migration-required' });
    expect(tree(home)).toEqual(before);
  });
});

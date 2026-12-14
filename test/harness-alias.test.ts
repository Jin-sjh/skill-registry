// scene-model 任务 7.3：harness 命令作为过期别名（规格 scene-management“harness 命令作为过期别名”，design D12）。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { saveProjectConfig } from '../src/config.js';
import { readAgentConfig } from '../src/scenes/agent-config.js';
import { updateWorkbench } from '../src/scenes/store.js';
import { readWorkbench, workbenchPath } from '../src/scenes/workbench.js';
import { buildContext } from '../src/sdk/context.js';
import { createClient } from '../src/sdk/index.js';
import { cli } from './_cli.js';
import { buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

// harness 夹具：claude-code 的 harness dev 与场景 dev 同名（迁移后改名 dev-harness），harness review 不改名；
// 迁移前已 harness use dev（设置的 model 为 opus，MCP search）。
function setup() {
  const home = mkdtempSync(join(tmpdir(), 'ha-'));
  dirs.push(home);
  const fx = buildFixture('harness', home);
  const run = (cwd: string, ...args: string[]) => cli(args, { home, cwd, env: sandboxEnv(home, 'claude-code') });
  expect(run(home, 'migrate', '--apply').code).toBe(0);
  const ctx = buildContext({ agent: 'claude-code', home, env: sandboxEnv(home) });
  const json = (cwd: string, ...args: string[]) => JSON.parse(run(cwd, ...args, '--json').out).data;
  return { home, project: fx.project, run, json, ctx };
}

describe('harness 别名（已迁移）', () => {
  it('每个 harness 命令多一行过期提示', () => {
    const t = setup();
    for (const args of [['list'], ['use', 'review', '--dry-run'], ['restore', 'nothing']]) {
      expect(t.run(t.home, 'harness', ...args).err).toContain('harness 已并入场景');
    }
  });

  it('list 把每个场景列为 harness（scene 为场景自身），当前场景标为激活', () => {
    const t = setup();
    const r = t.json(t.home, 'harness', 'list');
    const names = r.harnesses.map((h: any) => h.name).sort();
    expect(names).toEqual(Object.keys(readWorkbench(workbenchPath(t.home))!.scenes).sort());
    expect(r.harnesses.every((h: any) => h.scene === h.name)).toBe(true);
    const devH = r.harnesses.find((h: any) => h.name === 'dev-harness');
    expect(devH).toMatchObject({ mcp: ['search'], model: 'opus' });
    expect(r.active).toBe('work');
  });

  it('use：经 harness_aliases 查找，只对当前 Agent 激活，不收窄视图，投影到用户级', () => {
    const t = setup();
    const view = t.ctx.paths.viewDir;
    // 视图里有一个不在 dev-harness 场景中的已物化技能：不收窄时保留
    const before = existsSync(join(view, 'demo-beta'));
    const r = t.json(t.home, 'harness', 'use', 'dev');
    expect(r.status).toBe('ok');
    const f = readAgentConfig(t.ctx.paths.configFile);
    if (f.kind !== 'v2') throw new Error('未迁移');
    expect(f.config.active_scene).toBe('dev-harness');
    expect(existsSync(join(view, 'demo-beta'))).toBe(before);
    const mcp = JSON.parse(readFileSync(t.ctx.profile.mcpConfigPaths!.user, 'utf8'));
    expect(Object.keys(mcp.mcpServers)).toContain('search');
  });

  it('use：当前项目有 .skills.toml 时写项目级文件', () => {
    const t = setup();
    saveProjectConfig(t.project, { name: 'p', inherit_global: true, scenes: {} });
    t.run(t.project, 'harness', 'use', 'review');
    expect(existsSync(join(t.project, t.ctx.profile.mcpConfigPaths!.project))).toBe(true);
  });

  it('use：场景没有 MCP 也没有模型时不投影（不移除受管条目）', () => {
    const t = setup();
    t.run(t.home, 'harness', 'use', 'dev');
    const file = t.ctx.profile.mcpConfigPaths!.user;
    const projected = readFileSync(file, 'utf8');
    t.run(t.home, 'harness', 'use', 'general');
    expect(readFileSync(file, 'utf8')).toBe(projected);
  });

  it('use：不存在的名字报 missing', () => {
    const t = setup();
    expect(t.json(t.home, 'harness', 'use', 'nope').status).toBe('missing');
  });

  it('restore：经别名查找，恢复该场景最近一次投影前的配置', () => {
    const t = setup();
    const file = t.ctx.profile.mcpConfigPaths!.user;
    const original = readFileSync(file, 'utf8'); // 迁移前 harness use dev 的投影结果
    t.run(t.home, 'harness', 'use', 'dev');
    writeFileSync(file, JSON.stringify({ mcpServers: { changed: {} } }));
    t.run(t.home, 'harness', 'use', 'dev');
    const r = t.json(t.home, 'harness', 'restore', 'dev');
    expect(r.status).toBe('ok');
    expect(r.restored).toBe(true);
    // 恢复到第一次投影（迁移前 harness use dev）之前的备份：不是被改动后的内容
    expect(readFileSync(file, 'utf8')).not.toContain('changed');
    void original;
  });

  it('add：新建场景，--scene 被忽略并提示；setScene 返回 deprecated', () => {
    const t = setup();
    const r = t.json(t.home, 'harness', 'add', 'fresh', '--scene', 'work');
    expect(r).toMatchObject({ status: 'ok', scene: 'fresh', ignoredScene: 'work' });
    expect(readWorkbench(workbenchPath(t.home))!.scenes.fresh).toEqual({ skills: [], mcp: [], extra: {} });
    expect(t.run(t.home, 'harness', 'add', 'fresh2', '--scene', 'work').err).toContain('--scene');
    expect(t.json(t.home, 'harness', 'add', 'fresh').status).toBe('duplicate');
    const c = createClient({ agent: 'claude-code', home: t.home, env: sandboxEnv(t.home) });
    expect(c.harness.setScene('fresh', 'work').status).toBe('deprecated');
  });

  it('set-model 写当前 Agent 的覆盖；add-mcp/remove-mcp 改场景的 MCP；remove 删除场景', () => {
    const t = setup();
    t.run(t.home, 'harness', 'add', 'h');
    t.run(t.home, 'harness', 'set-model', 'h', 'sonnet');
    const f = readAgentConfig(t.ctx.paths.configFile);
    if (f.kind !== 'v2') throw new Error('未迁移');
    expect(f.config.overrides.h.model).toEqual({ name: 'sonnet' });
    t.run(t.home, 'harness', 'add-mcp', 'h', '--mcp', 'search');
    expect(readWorkbench(workbenchPath(t.home))!.scenes.h.mcp).toEqual(['search']);
    expect(t.json(t.home, 'harness', 'add-mcp', 'h', '--mcp', 'nope').status).toBe('undefined-mcp');
    t.run(t.home, 'harness', 'remove-mcp', 'h', '--mcp', 'search');
    expect(readWorkbench(workbenchPath(t.home))!.scenes.h.mcp).toEqual([]);
    expect(t.json(t.home, 'harness', 'remove', 'h').status).toBe('ok');
    expect(readWorkbench(workbenchPath(t.home))!.scenes.h).toBeUndefined();
    void mkdirSync;
    void updateWorkbench;
  });
});

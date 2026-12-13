// scene-model 任务 3.4：哪些命令触发迁移（design D3 触发表）与先校验后落盘。
// 命令在 C3–C6 改用新模型时逐个接入这个入口；这里在服务层逐类验证入口本身。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { buildContext } from '../src/sdk/context.js';
import type { AgentContext } from '../src/sdk/context.js';
import { readAgentConfig } from '../src/scenes/agent-config.js';
import { migrationLogPath, pendingPath } from '../src/scenes/migrate-apply.js';
import { workbenchPath } from '../src/scenes/workbench.js';
import { migrationGate, migrationKind } from '../src/service/migration.js';
import { buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';
import type { FixtureName } from './fixtures/scene-legacy/build.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function tree(home: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(home, p)] = readFileSync(p, 'base64');
    }
  };
  walk(home);
  return out;
}

function setup(name: FixtureName, agent = 'workbuddy', env: Record<string, string | undefined> = {}): { home: string; ctx: AgentContext } {
  const home = mkdtempSync(join(tmpdir(), 'mt-'));
  dirs.push(home);
  const fx = buildFixture(name, home);
  return { home, ctx: buildContext({ agent, home, env: { ...sandboxEnv(home, agent), ...env }, projectRoot: fx.project }) };
}

describe('触发表', () => {
  it.each([
    ['list', {}],
    ['why', {}],
    ['scene list', {}],
    ['scene show', {}],
    ['store orphans', {}],
    ['doctor', {}],
    ['agent list', {}],
    ['config get', {}],
    ['use', { dryRun: true }],
    ['install', {}],
    ['update', {}],
    ['uninstall', {}],
    ['import', {}],
    ['restore', {}],
    ['migrate', {}],
    ['scene import', {}],
  ])('读：%s %o', (cmd, opts) => expect(migrationKind(cmd, opts)).toBe('read'));

  it.each([
    ['use', {}],
    ['sync', {}],
    ['add', {}],
    ['remove', {}],
    ['scene add', {}],
    ['scene rename', {}],
    ['mcp add', {}],
    ['mcp edit', {}],
    ['mcp remove', {}],
    ['config set', { key: 'tier-presets' }],
    ['import', { apply: true }],
    ['init', {}],
  ])('改场景模型：%s %o', (cmd, opts) => expect(migrationKind(cmd, opts)).toBe('write'));

  it.each([
    ['doctor', { fix: true }],
    ['restore', { apply: true }],
    ['install', { apply: true }],
    ['update', { apply: true }],
    ['uninstall', { apply: true }],
    ['config set', { key: 'mode' }],
    ['config set', { key: 'link' }],
    ['config set', { key: 'share-registry' }],
    ['config set', { key: 'tier-preset' }],
    ['harness restore', {}],
  ])('不碰场景模型：%s %o', (cmd, opts) => expect(migrationKind(cmd, opts)).toBe('none'));
});

describe('入口', () => {
  it('读：零写入，提示写给调用方（标准错误或 warnings），内存视图与旧结果相同', () => {
    const { home, ctx } = setup('multi-diff', 'claude-code');
    const before = tree(home);
    const g = migrationGate(ctx, 'list');
    expect(tree(home)).toEqual(before);
    expect(g.notice).toContain('skills migrate');
    expect(g.config.scenes.work.global).toEqual(loadConfig(ctx.paths.configFile).scenes.work.global);
    expect(g.config.active_scene).toBe('work');
  });

  it('读：没有可迁移的内容时不提示', () => {
    const home = mkdtempSync(join(tmpdir(), 'mt-'));
    dirs.push(home);
    const ctx = buildContext({ agent: 'workbuddy', home, env: sandboxEnv(home) });
    expect(migrationGate(ctx, 'list').notice).toBeUndefined();
    expect(readdirSync(home)).toEqual([]);
  });

  it('改场景模型：校验失败时不迁移、不写任何文件', () => {
    const { home, ctx } = setup('basic');
    const before = tree(home);
    expect(() =>
      migrationGate(ctx, 'add', {}, (view) => {
        expect(view.scenes.general.global.length).toBe(3); // 在内存迁移结果上校验
        throw new Error('技能不存在');
      }),
    ).toThrow('技能不存在');
    expect(tree(home)).toEqual(before);
  });

  it('改场景模型：校验通过后迁移，返回迁移报告', () => {
    const { home, ctx } = setup('multi-diff');
    const g = migrationGate(ctx, 'use', { autoMigrate: true }, () => {});
    expect(g.migration?.workbench.migratedFrom).toEqual(['workbuddy', 'claude-code', 'codex']);
    expect(readAgentConfig(ctx.paths.configFile).kind).toBe('v2');
    expect(existsSync(workbenchPath(home))).toBe(true);
    expect(migrationGate(ctx, 'use', {}, () => {}).migration).toBeUndefined(); // 已迁移
  });

  it('C3–C5：没有共享场景文件时，校验后返回 migration-required，不写文件；已有共享文件时增量纳入新 Agent', () => {
    const { home, ctx } = setup('basic');
    const before = tree(home);
    let validated = false;
    expect(migrationGate(ctx, 'add', {}, () => void (validated = true))).toMatchObject({ status: 'migration-required' });
    expect(validated).toBe(true);
    expect(tree(home)).toEqual(before);
    migrationGate(ctx, 'add', { autoMigrate: true }, () => {});
    mkdirSync(join(home, '.codex'), { recursive: true });
    const g = migrationGate(ctx, 'add', {}, () => {});
    expect(g.migration?.agents.map((a) => a.agent)).toEqual(['codex']);
    expect(Object.keys(g.model!.agents).sort()).toEqual(['codex', 'workbuddy']);
  });

  it('不碰场景模型：不迁移', () => {
    const { home, ctx } = setup('basic');
    const before = tree(home);
    expect(migrationGate(ctx, 'doctor', { fix: true })).toEqual({});
    expect(migrationGate(ctx, 'config set', { key: 'mode' })).toEqual({});
    expect(tree(home)).toEqual(before);
  });

  it('SKILLS_NO_MIGRATE=1：改场景模型的命令返回 migration-required，读命令照常', () => {
    const { home, ctx } = setup('basic', 'workbuddy', { SKILLS_NO_MIGRATE: '1' });
    const before = tree(home);
    expect(migrationGate(ctx, 'add', {}, () => {})).toMatchObject({ status: 'migration-required' });
    expect(migrationGate(ctx, 'list').config.scenes.general.global.length).toBe(3);
    expect(tree(home)).toEqual(before);
  });

  it('迁移被阻塞：写命令抛 MIGRATION_BLOCKED 且零写入；读命令按旧配置读取并提示原因', () => {
    const { home, ctx } = setup('basic');
    const codex = buildContext({ agent: 'codex', home, env: sandboxEnv(home, 'codex') }).paths.configFile;
    mkdirSync(dirname(codex), { recursive: true });
    writeFileSync(codex, 'mode = \n');
    const before = tree(home);
    expect(() => migrationGate(ctx, 'add', { autoMigrate: true }, () => {})).toThrow(expect.objectContaining({ code: 'MIGRATION_BLOCKED' }));
    const g = migrationGate(ctx, 'list');
    expect(g.notice).toContain(codex);
    expect(g.config.scenes.general.global).toEqual([]);
    expect(tree(home)).toEqual(before);
  });

  it('启动时先做崩溃恢复（任何类别）', () => {
    const { home, ctx } = setup('basic');
    writeFileSync(migrationLogPath(home), JSON.stringify({ version: 1, stamp: 'x', workbench: workbenchPath(home), files: [] }));
    writeFileSync(pendingPath(home), 'schema = "1"\n');
    migrationGate(ctx, 'doctor', { fix: true });
    expect(existsSync(pendingPath(home))).toBe(false);
    expect(existsSync(migrationLogPath(home))).toBe(false);
  });
});

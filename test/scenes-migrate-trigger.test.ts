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
import { MIGRATION_NOTICE, migrationGate, migrationKind } from '../src/service/migration.js';
import { cli } from './_cli.js';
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

  // scene-model 任务 7.8：C6 起缺省自动迁移（C3–C5 时返回 migration-required）；autoMigrate: false 仍可关闭
  it('没有共享场景文件时缺省自动迁移（autoMigrate: false 时返回 migration-required、不写）；已有共享文件时增量纳入新 Agent', () => {
    const { home, ctx } = setup('basic');
    const before = tree(home);
    let validated = false;
    expect(migrationGate(ctx, 'add', { autoMigrate: false }, () => void (validated = true))).toMatchObject({ status: 'migration-required' });
    expect(validated).toBe(true);
    expect(tree(home)).toEqual(before);
    expect(migrationGate(ctx, 'add', {}, () => {}).migration).toBeDefined();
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

// scene-model 任务 7.8：打开自动迁移后的命令行入口
describe('命令行：自动迁移打开（C6）', () => {
  const cliIn = (home: string, project: string, agent: string, extra: Record<string, string> = {}) => (...args: string[]) =>
    cli(args, { home, cwd: project, env: { ...sandboxEnv(home, agent), ...extra } });
  function fixture(name: FixtureName = 'multi-diff') {
    const home = mkdtempSync(join(tmpdir(), 'mt-cli-'));
    dirs.push(home);
    const fx = buildFixture(name, home);
    return { home, project: fx.project };
  }

  it('读命令：尚未迁移时在标准错误输出提示，零写入；迁移后不再提示', () => {
    const { home, project } = fixture();
    const run = cliIn(home, project, 'claude-code');
    const before = tree(home);
    for (const args of [['list'], ['why', 'demo-alpha'], ['harness', 'list'], ['agent', 'list'], ['config', 'get'], ['store', 'orphans']]) {
      const r = run(...args);
      expect(r.err, args.join(' ')).toContain(MIGRATION_NOTICE);
    }
    expect(tree(home)).toEqual(before);
    expect(run('migrate', '--apply').code).toBe(0);
    expect(run('list').err).not.toContain(MIGRATION_NOTICE);
  });

  it('doctor：未迁移的旧配置报警告（不写文件）；迁移后不再报', () => {
    const { home, project } = fixture();
    const run = cliIn(home, project, 'claude-code');
    const before = tree(home);
    const r = JSON.parse(run('doctor', '--json').out).data;
    expect(r.items.find((i: { id: string }) => i.id === 'migration.pending')).toMatchObject({ level: 'warn', message: MIGRATION_NOTICE });
    expect(tree(home)).toEqual(before);
    run('migrate', '--apply');
    const after = JSON.parse(run('doctor', '--json').out).data;
    expect(after.items.some((i: { id: string }) => i.id === 'migration.pending')).toBe(false);
  });

  it('init 在已有旧配置上先迁移，再报告配置（skill-lifecycle “已有旧配置”场景）', () => {
    const { home, project } = fixture();
    const r = cliIn(home, project, 'claude-code')('init');
    expect(r.code).toBe(0);
    expect(existsSync(workbenchPath(home))).toBe(true);
    expect(readAgentConfig(buildContext({ agent: 'claude-code', home, env: sandboxEnv(home) }).paths.configFile).kind).toBe('v2');
    expect(r.out).toContain('配置已存在'); // 先迁移，再报告配置已存在
    expect(readdirSync(join(home, '.config', 'skills-claude-code')).some((n) => n.startsWith('config.toml.pre-scene-model'))).toBe(true);
  });

  it('--json 与 --dry-run、scene list：尚未迁移时提示进入 warnings 或标准错误，data 不变', () => {
    const { home, project } = fixture();
    const run = cliIn(home, project, 'claude-code');
    const before = tree(home);
    for (const args of [['list'], ['scene', 'list'], ['use', 'general', '--dry-run']]) {
      const o = JSON.parse(run(...args, '--json').out);
      expect(o.warnings, args.join(' ')).toEqual([MIGRATION_NOTICE]);
    }
    expect(run('use', 'general', '--dry-run').err).toContain(MIGRATION_NOTICE);
    expect(tree(home)).toEqual(before);
    run('migrate', '--apply');
    expect(JSON.parse(run('list', '--json').out).warnings).toBeUndefined();
  });

  it('迁移日志被截断（写到一半被杀）：命令不崩溃，丢弃日志后照常迁移', () => {
    const { home, project } = fixture();
    writeFileSync(migrationLogPath(home), '{"version": 1, "stamp": "2026');
    const r = cliIn(home, project, 'claude-code')('use', 'general');
    expect(r.code).toBe(0);
    expect(existsSync(migrationLogPath(home))).toBe(false);
    expect(existsSync(workbenchPath(home))).toBe(true);
  });

  // design 风险表：旧版本（如旧版桌面端）改写后的配置丢掉 schema 键，doctor 检出并提示同时升级
  it('doctor：迁移后某个 Agent 的配置不是 schema 2（被旧版本改写）时报警告', () => {
    const { home, project } = fixture();
    const run = cliIn(home, project, 'claude-code');
    run('migrate', '--apply');
    const cfg = buildContext({ agent: 'claude-code', home, env: sandboxEnv(home) }).paths.configFile;
    writeFileSync(cfg, 'active_scene = "general"\nmode = "lenient"\nlink = "symlink"\n');
    const r = JSON.parse(run('doctor', '--json').out).data;
    const item = r.items.find((i: { id: string }) => i.id === 'migration.legacy-config');
    expect(item).toMatchObject({ level: 'warn' });
    expect(item.message).toContain('claude-code');
    expect(item.message).toContain('同时升级');
  });

  it('旧命令不再走旧路径：add、use、sync、harness add、mcp add 先迁移再按新模型写', () => {
    for (const args of [
      ['add', 'demo-alpha', '--scene', 'work'],
      ['use', 'general'],
      ['sync'],
      ['harness', 'add', 'h'],
      ['mcp', 'add', 'm', '--command', 'npx'],
    ]) {
      const { home, project } = fixture();
      const r = cliIn(home, project, 'claude-code')(...args);
      expect(r.code, args.join(' ')).toBe(0);
      expect(existsSync(workbenchPath(home)), args.join(' ')).toBe(true);
      expect(readAgentConfig(buildContext({ agent: 'claude-code', home, env: sandboxEnv(home) }).paths.configFile).kind, args.join(' ')).toBe('v2');
    }
  });

  it('SKILLS_NO_MIGRATE=1：上述写入命令返回 migration-required，零写入', () => {
    const { home, project } = fixture();
    const run = cliIn(home, project, 'claude-code', { SKILLS_NO_MIGRATE: '1' });
    const before = tree(home);
    for (const args of [['add', 'demo-alpha', '--scene', 'work'], ['use', 'general'], ['sync'], ['harness', 'add', 'h'], ['harness', 'use', 'dev'], ['mcp', 'add', 'm', '--command', 'npx']]) {
      const r = run(...args, '--json');
      expect(JSON.parse(r.out).data.status, args.join(' ')).toBe('migration-required');
    }
    expect(tree(home)).toEqual(before);
  });
});

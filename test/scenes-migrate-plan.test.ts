// scene-model 任务 3.1：迁移计算（design D3 第 1–7 步）。只读：收集输入与计算计划都不写文件。
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { defaultConfig, saveConfig } from '../src/config.js';
import { buildContext } from '../src/sdk/context.js';
import { collectMigrationInput, planMigration, validSceneName } from '../src/scenes/migrate.js';
import type { MigrationPlan } from '../src/scenes/migrate.js';
import { emptyWorkbench } from '../src/scenes/workbench.js';
import { buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';
import type { FixtureName } from './fixtures/scene-legacy/build.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const ALL = ['demo-alpha', 'demo-beta', 'demo-gamma'];

function snapshotTree(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(root, p)] = readFileSync(p, 'base64');
    }
  };
  walk(root);
  return out;
}

function plan(name: FixtureName, opts = {}): { plan: MigrationPlan; home: string } {
  const home = mkdtempSync(join(tmpdir(), 'mp-'));
  dirs.push(home);
  const fx = buildFixture(name, home);
  const before = snapshotTree(home);
  const input = collectMigrationInput({ home, env: sandboxEnv(home), platform: process.platform });
  const result = planMigration(input, opts);
  expect(snapshotTree(home)).toEqual(before); // 只读
  if ('blocked' in result) throw new Error(`意外阻塞: ${JSON.stringify(result.reasons)}`);
  expect(result.workbench.migratedFrom).toEqual(fx.agents);
  return { plan: result, home };
}

const cfgOf = (p: MigrationPlan, agent: string) => p.agents.find((a) => a.agent === agent)!;

describe('迁移计算：C0 夹具', () => {
  it('basic：宽松模式空 general 展开为全部技能', () => {
    const { plan: p } = plan('basic');
    expect(p.workbench.scenes.general.skills).toEqual(ALL);
    expect(cfgOf(p, 'workbuddy').config).toMatchObject({ schema: '2', active_scene: 'general', mode: 'lenient', overrides: {} });
    expect(cfgOf(p, 'workbuddy').created).toBe(false);
  });

  it('multi-same：同名同内容合并为一份，没有覆盖', () => {
    const { plan: p } = plan('multi-same');
    expect(Object.keys(p.workbench.scenes).sort()).toEqual(['general', 'work']);
    expect(p.workbench.scenes.work.skills).toEqual(['demo-alpha', 'demo-beta']);
    for (const a of ['workbuddy', 'claude-code', 'codex']) expect(cfgOf(p, a).config.overrides).toEqual({});
  });

  it('multi-diff：内置顺序第一个为共享定义，其余写覆盖；active_scene 保留', () => {
    const { plan: p } = plan('multi-diff');
    expect(p.workbench.scenes.work.skills).toEqual(['demo-alpha', 'demo-beta']);
    expect(cfgOf(p, 'workbuddy').config.overrides).toEqual({});
    expect(cfgOf(p, 'claude-code').config.overrides).toEqual({ work: { skills: ['demo-alpha'] } });
    expect(cfgOf(p, 'codex').config.overrides).toEqual({ work: { skills: ['demo-beta', 'demo-gamma'] } });
    expect(cfgOf(p, 'codex').config.active_scene).toBe('general');
  });

  it('harness：与已有场景同名的改名并记 harness_aliases、改写投影记录；模型写成覆盖', () => {
    const { plan: p, home } = plan('harness');
    const wb = p.workbench;
    expect(wb.scenes.dev.skills).toEqual(['demo-beta']);
    expect(wb.scenes['dev-harness']).toMatchObject({ skills: ['demo-alpha'], mcp: ['search'] });
    expect(wb.scenes['dev-harness'].model).toBeUndefined();
    expect(wb.scenes.review).toMatchObject({ skills: ['demo-alpha'], mcp: ['search'] });
    expect(wb.harnessAliases).toEqual({ dev: 'dev-harness' });
    expect(wb.mcp.search).toMatchObject({ name: 'search', command: 'npx' });
    const cc = cfgOf(p, 'claude-code');
    expect(cc.config.active_scene).toBe('work');
    expect(cc.config.overrides).toEqual({ 'dev-harness': { model: { name: 'opus' } } });
    const lockFile = buildContext({ agent: 'claude-code', home, env: sandboxEnv(home) }).paths.harnessLockFile;
    expect(p.lockRewrites).toEqual([{ agent: 'claude-code', path: lockFile, from: 'dev', to: 'dev-harness' }]);
    expect(p.report.activeHarness).toEqual({ 'claude-code': 'dev' });
  });

  it('harness-dangling：引用不存在场景的 harness 取当前场景的技能；active_scene 不按 active_harness 改写', () => {
    const { plan: p } = plan('harness-dangling');
    expect(p.workbench.scenes.orphan).toMatchObject({ skills: ['demo-alpha'], mcp: ['search'] });
    expect(p.workbench.scenes.dev).toMatchObject({ skills: ['demo-alpha'], mcp: ['search'] });
    expect(cfgOf(p, 'workbuddy').config.active_scene).toBe('work');
    expect(cfgOf(p, 'claude-code').config.active_scene).toBe('work');
    expect(cfgOf(p, 'claude-code').config.overrides).toEqual({ work: { skills: ['demo-beta'] } });
    expect(p.report.activeHarness).toEqual({ workbuddy: 'orphan', 'claude-code': 'gone' });
    expect(p.lockRewrites).toEqual([]);
  });

  it('active-missing：以 active_scene 的名字新建场景并展开', () => {
    const { plan: p } = plan('active-missing');
    expect(p.workbench.scenes.deleted.skills).toEqual(ALL);
    expect(p.workbench.scenes.general.skills).toEqual(['demo-alpha']);
    expect(cfgOf(p, 'workbuddy').config.active_scene).toBe('deleted');
    expect(p.report.createdScenes).toEqual([{ agent: 'workbuddy', scene: 'deleted' }]);
  });

  it('mcp-conflict：同名不同内容的 MCP 库内改名，server_name 保持原名，引用随之改写', () => {
    const { plan: p } = plan('mcp-conflict');
    expect(p.workbench.mcp.search).toMatchObject({ command: 'npx' });
    expect(p.workbench.mcp.search.server_name).toBeUndefined();
    expect(p.workbench.mcp['search@claude-code']).toMatchObject({ name: 'search@claude-code', server_name: 'search', command: 'uvx' });
    expect(p.workbench.scenes.h).toMatchObject({ skills: ALL, mcp: ['search'] });
    expect(cfgOf(p, 'claude-code').config.overrides).toEqual({ h: { mcp: ['search@claude-code'] } });
    expect(p.report.mcpRenames).toEqual([{ agent: 'claude-code', from: 'search', to: 'search@claude-code' }]);
  });

  it('strict：严格模式空订阅不展开', () => {
    const { plan: p } = plan('strict');
    expect(p.workbench.scenes.general.skills).toEqual([]);
    expect(cfgOf(p, 'workbuddy').config.mode).toBe('strict');
  });

  it('no-share：按该 Agent 自己的注册表展开', () => {
    const { plan: p } = plan('no-share');
    expect(p.workbench.scenes.general.skills).toEqual(['demo-alpha']);
    expect(cfgOf(p, 'codex').config.overrides).toEqual({ general: { skills: ['demo-delta'] } });
    expect(cfgOf(p, 'codex').config.share_registry).toBe(false);
  });

  it('unconfigured：为检测到但没有配置的 Agent 建配置，生效仍为全部技能', () => {
    const { plan: p } = plan('unconfigured');
    const cc = cfgOf(p, 'claude-code');
    expect(cc.created).toBe(true);
    expect(cc.config.active_scene).toBe('general');
    expect(cc.config.overrides.general?.skills ?? p.workbench.scenes.general.skills).toEqual(ALL);
  });

  it('project：场景不改名，计划不涉及项目文件', () => {
    const { plan: p, home } = plan('project');
    expect(Object.keys(p.workbench.scenes).sort()).toEqual(['general', 'other', 'work']);
    const touched = [...p.agents.map((a) => a.path), ...p.lockRewrites.map((l) => l.path)];
    expect(touched.some((f) => f.startsWith(join(home, 'proj')))).toBe(false);
  });

  it('baseline-final：capture.sh 之后的状态可以迁移', () => {
    const { plan: p } = plan('baseline-final');
    expect(p.workbench.scenes.work.skills).toEqual(['demo-alpha']);
    expect(p.workbench.scenes.dev).toMatchObject({ skills: ['demo-alpha'], mcp: ['demo-search'] });
    expect(p.workbench.scenes.orphan).toMatchObject({ skills: ['demo-alpha'] });
    expect(cfgOf(p, 'workbuddy').config.active_scene).toBe('work');
  });
});

describe('迁移计算：阻塞与选项', () => {
  function home(): string {
    const h = mkdtempSync(join(tmpdir(), 'mp-'));
    dirs.push(h);
    return h;
  }
  const collect = (h: string) => collectMigrationInput({ home: h, env: sandboxEnv(h), platform: process.platform });
  const cfgFile = (h: string, a: string) => buildContext({ agent: a, home: h, env: sandboxEnv(h) }).paths.configFile;

  it('场景名规则：非空、无控制字符与 / \\、不超过 64 个字符；中文、空格、引号可以', () => {
    for (const ok of ['general', '写作', 'a b', 'say "hi"']) expect(validSceneName(ok)).toBe(true);
    for (const bad of ['', 'a/b', 'a\\b', 'a\nb', 'x'.repeat(65)]) expect(validSceneName(bad)).toBe(false);
  });

  it('配置无法解析：阻塞并列出文件，不写任何文件', () => {
    const h = home();
    mkdirSync(join(h, '.config', 'skills'), { recursive: true });
    writeFileSync(cfgFile(h, 'workbuddy'), 'mode = \n');
    const r = planMigration(collect(h));
    expect(r).toMatchObject({ blocked: true });
    expect('blocked' in r && r.reasons[0].file).toBe(cfgFile(h, 'workbuddy'));
  });

  it('agents.toml 无法解析：阻塞', () => {
    const h = home();
    mkdirSync(join(h, '.config', 'skills'), { recursive: true });
    writeFileSync(join(h, '.config', 'skills', 'agents.toml'), 'agents = [\n');
    const r = planMigration(collect(h));
    expect(r).toMatchObject({ blocked: true });
    expect('blocked' in r && r.reasons[0].file).toContain('agents.toml');
  });

  it('不合法的场景名：阻塞；--rename 改名后可迁移（active_scene 随之改）', () => {
    const h = home();
    const cfg = defaultConfig();
    cfg.scenes['a/b'] = { global: ['x'] };
    cfg.active_scene = 'a/b';
    saveConfig(cfg, cfgFile(h, 'workbuddy'));
    const r = planMigration(collect(h));
    expect(r).toMatchObject({ blocked: true });
    expect('blocked' in r && r.reasons[0].reason).toContain('a/b');
    const ok = planMigration(collect(h), { renames: { 'a/b': 'ab' } });
    if ('blocked' in ok) throw new Error('仍阻塞');
    expect(ok.workbench.scenes.ab.skills).toEqual(['x']);
    expect(cfgOf(ok, 'workbuddy').config.active_scene).toBe('ab');
  });

  it('--skip-agent：该 Agent 不参与，记入 skipped_agents；它的阻塞原因不再阻塞', () => {
    const h = home();
    saveConfig(defaultConfig(), cfgFile(h, 'workbuddy'));
    mkdirSync(join(h, '.config', 'skills-codex'), { recursive: true });
    writeFileSync(cfgFile(h, 'codex'), 'mode = \n');
    const r = planMigration(collect(h), { skipAgents: ['codex'] });
    if ('blocked' in r) throw new Error('仍阻塞');
    expect(r.agents.map((a) => a.agent)).toEqual(['workbuddy']);
    expect(r.workbench.skippedAgents).toEqual(['codex']);
  });

  it('没有任何旧配置也没有检测到 Agent：只有 general', () => {
    const r = planMigration(collect(home()));
    if ('blocked' in r) throw new Error('阻塞');
    expect(r.agents).toEqual([]);
    expect(Object.keys(r.workbench.scenes)).toEqual(['general']);
  });

  it('增量：已有共享定义优先，新 Agent 不同的内容写成覆盖', () => {
    const h = home();
    const cfg = defaultConfig();
    cfg.scenes.work = { global: ['demo-gamma'] };
    saveConfig(cfg, cfgFile(h, 'codex'));
    const existing = emptyWorkbench();
    existing.migratedFrom = ['workbuddy'];
    existing.scenes.general = { skills: ['demo-alpha'], mcp: [], extra: {} };
    existing.scenes.work = { skills: ['demo-alpha'], mcp: [], extra: {} };
    const input = collect(h);
    const r = planMigration({ ...input, existing });
    if ('blocked' in r) throw new Error('阻塞');
    expect(r.workbench.scenes.work.skills).toEqual(['demo-alpha']);
    expect(r.workbench.migratedFrom).toEqual(['workbuddy', 'codex']);
    expect(cfgOf(r, 'codex').config.overrides).toEqual({ general: { skills: [] }, work: { skills: ['demo-gamma'] } });
  });
});

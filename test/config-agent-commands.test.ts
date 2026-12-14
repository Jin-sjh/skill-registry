// scene-model 任务 7.2：config get/set、agent list、agent set-path（design D10，规格 model-tiers、agent-adapters、scene-management）。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { afterAll, describe, expect, it } from 'vitest';
import { agentsTomlPath, resolveAdapter } from '../src/adapters/load.js';
import { readAgentConfig } from '../src/scenes/agent-config.js';
import { readWorkbench, workbenchPath } from '../src/scenes/workbench.js';
import { buildContext } from '../src/sdk/context.js';
import { cli } from './_cli.js';
import { buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function setup(migrate = true) {
  const home = mkdtempSync(join(tmpdir(), 'cfg-'));
  dirs.push(home);
  buildFixture('multi-diff', home);
  const run = (agent: string, ...args: string[]) => cli(args, { home, cwd: home, env: sandboxEnv(home, agent) });
  if (migrate) expect(run('claude-code', 'migrate', '--apply').code).toBe(0);
  const json = (agent: string, ...args: string[]) => JSON.parse(run(agent, ...args, '--json').out).data;
  const ctx = (agent: string) => buildContext({ agent, home, env: sandboxEnv(home) });
  return { home, run, json, ctx };
}

describe('config get / set', () => {
  it('缺省预设：claude-code 为 claude，codex 为 openai，其余为 custom', () => {
    const t = setup(false);
    expect(t.json('claude-code', 'config', 'get', 'tier-preset').value).toBe('claude');
    expect(t.json('codex', 'config', 'get', 'tier-preset').value).toBe('openai');
    expect(t.json('workbuddy', 'config', 'get', 'tier-preset').value).toBe('custom');
    expect(t.run('workbuddy', 'config', 'get', 'tier-preset', '--agent', 'claude-code').out.trim()).toBe('claude');
  });

  it('按 Agent 的键：只改该 Agent 的配置，不触发迁移', () => {
    const t = setup(false);
    expect(t.json('claude-code', 'config', 'set', 'mode', 'strict').status).toBe('ok');
    expect(t.json('claude-code', 'config', 'set', 'link', 'copy').status).toBe('ok');
    expect(t.json('claude-code', 'config', 'set', 'share-registry', 'false').status).toBe('ok');
    expect(t.json('claude-code', 'config', 'set', 'tier-preset', 'openai').status).toBe('ok');
    expect(existsSync(workbenchPath(t.home))).toBe(false);
    const f = readAgentConfig(t.ctx('claude-code').paths.configFile);
    if (f.kind === 'missing') throw new Error('缺配置');
    expect(f.config).toMatchObject({ mode: 'strict', link: 'copy', share_registry: false, tier_preset: 'openai' });
    expect(t.json('claude-code', 'config', 'get', 'mode').value).toBe('strict');
    expect(t.json('claude-code', 'config', 'get', 'share-registry').value).toBe(false);
    // 其他 Agent 不受影响
    expect(t.json('codex', 'config', 'get', 'mode').value).toBe('lenient');
  });

  it('值不合法、预设不存在、未知键：报错不写', () => {
    const t = setup();
    const file = t.ctx('claude-code').paths.configFile;
    const before = readFileSync(file, 'utf8');
    expect(t.json('claude-code', 'config', 'set', 'mode', 'loose').status).toBe('invalid-value');
    expect(t.json('claude-code', 'config', 'set', 'share-registry', 'maybe').status).toBe('invalid-value');
    expect(t.json('claude-code', 'config', 'set', 'tier-preset', 'nope').status).toBe('unknown-preset');
    expect(t.json('claude-code', 'config', 'set', 'colour', 'red').status).toBe('unknown-key');
    expect(t.json('claude-code', 'config', 'get', 'colour').status).toBe('unknown-key');
    expect(t.json('claude-code', 'config', 'set', 'tiers.openai.huge', 'x').status).toBe('invalid-value');
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(t.run('claude-code', 'config', 'set', 'colour', 'red').err).toContain('tier-preset');
  });

  it('tiers.<预设>.<档位>：写共享存储；用户预设可被 tier-preset 选用', () => {
    const t = setup();
    expect(t.json('claude-code', 'config', 'set', 'tiers.openai.pro', 'my-model').status).toBe('ok');
    expect(t.json('codex', 'config', 'get', 'tiers.openai.pro').value).toBe('my-model');
    expect(readWorkbench(workbenchPath(t.home))!.tierPresets.openai).toEqual({ pro: 'my-model' });
    // 内置预设的未覆盖档位仍可读
    expect(t.json('codex', 'config', 'get', 'tiers.claude.lite').value).toBe('haiku');
    // 新建预设后可选用
    expect(t.json('claude-code', 'config', 'set', 'tiers.mine.lite', 'm1').status).toBe('ok');
    expect(t.json('claude-code', 'config', 'set', 'tier-preset', 'mine').status).toBe('ok');
  });

  // scene-model 任务 7.8：未迁移时 tiers.* 先自动迁移；应急开关 SKILLS_NO_MIGRATE=1 时返回 migration-required、不写
  it('tiers.* 未迁移时：自动迁移后写入；SKILLS_NO_MIGRATE=1 时返回 migration-required，不写', () => {
    const t = setup(false);
    const noMigrate = cli(['config', 'set', 'tiers.openai.pro', 'x', '--json'], { home: t.home, cwd: t.home, env: { ...sandboxEnv(t.home, 'claude-code'), SKILLS_NO_MIGRATE: '1' } });
    expect(JSON.parse(noMigrate.out).data.status).toBe('migration-required');
    expect(existsSync(workbenchPath(t.home))).toBe(false);
    expect(t.json('claude-code', 'config', 'set', 'tiers.openai.pro', 'x').status).toBe('ok');
    expect(existsSync(workbenchPath(t.home))).toBe(true);
  });

  it('config get 不带键：列出全部键', () => {
    const t = setup();
    const r = t.json('claude-code', 'config', 'get');
    expect(r.values).toMatchObject({ mode: 'lenient', 'tier-preset': 'claude', 'tiers.claude.pro': 'opus' });
    expect(t.run('claude-code', 'config', 'get').out).toContain('tiers.claude.pro = opus');
  });
});

describe('agent list', () => {
  it('各列：检测、配置、视图、MCP 文件与格式、模型写入、面支持、预设、是否被排除', () => {
    const t = setup();
    const r = t.json('claude-code', 'agent', 'list');
    const cc = r.agents.find((a: any) => a.name === 'claude-code');
    expect(cc).toMatchObject({ detected: true, configured: true, mcp: { format: 'json' }, model: { shape: 'claude-settings' }, tierPreset: 'claude', skipped: false });
    expect(cc.model.file).toMatch(/settings\.json$/);
    expect(cc.facets).toEqual({ skills: 'write', mcp: 'write', model: 'write' });
    const codex = r.agents.find((a: any) => a.name === 'codex');
    expect(codex).toMatchObject({ mcp: { format: 'toml' }, tierPreset: 'openai' });
    const gemini = r.agents.find((a: any) => a.name === 'gemini');
    expect(gemini).toMatchObject({ detected: false, configured: false, facets: { mcp: 'absent', model: 'absent' } });
    const copilot = r.agents.find((a: any) => a.name === 'copilot');
    expect(copilot.facets.model).toBe('declared'); // ui-only
    const text = t.run('claude-code', 'agent', 'list').out;
    expect(text).toContain('claude-code');
    expect(text).toContain('settings.json');
  });

  it('被 --skip-agent 排除的 Agent 标出', () => {
    const t = setup(false);
    expect(t.run('claude-code', 'migrate', '--apply', '--skip-agent', 'codex').code).toBe(0);
    expect(t.json('claude-code', 'agent', 'list').agents.find((a: any) => a.name === 'codex').skipped).toBe(true);
  });
});

describe('agent set-path', () => {
  it('写 agents.toml 中该 Agent 的覆盖：其他条目不变，证据为未验证并注明用户声明', () => {
    const t = setup();
    const file = agentsTomlPath(t.home);
    mkdirSync(join(t.home, '.config', 'skills'), { recursive: true });
    writeFileSync(file, '# 我的 Agent\n[[agents]]\nname = "mine"\nview_dir = "~/.mine/skills"\n');
    const target = join(t.home, 'x', 'mcp.json');
    expect(t.json('claude-code', 'agent', 'set-path', 'trae', 'mcp', target).status).toBe('ok');
    const doc = parse(readFileSync(file, 'utf8')) as any;
    expect(doc.agents).toEqual([{ name: 'mine', view_dir: '~/.mine/skills' }]);
    expect(doc.overrides.trae).toEqual({ mcp: target });
    expect(readFileSync(file, 'utf8')).toContain('# 我的 Agent');
    const a = resolveAdapter('trae', t.home);
    expect(a.mcp?.user).toBe(target);
    expect(a.evidence.mcp).toMatchObject({ level: 'unverified', note: '用户声明' });
    // 别名与检测等其他字段不变
    const before = resolveAdapter('claude-code', t.home);
    expect(t.json('claude-code', 'agent', 'set-path', 'claude', 'skills', join(t.home, 'my-skills')).status).toBe('ok');
    const after = resolveAdapter('claude-code', t.home);
    expect(after.skills.user).toBe(join(t.home, 'my-skills'));
    expect(after.aliases).toEqual(before.aliases);
    expect(after.detect).toEqual(before.detect);
    expect(after.evidence.skills).toMatchObject({ level: 'unverified', note: '用户声明' });
    // 再设一次同一面：覆盖值
    t.run('claude-code', 'agent', 'set-path', 'trae', 'mcp', join(t.home, 'y.json'));
    expect((parse(readFileSync(file, 'utf8')) as any).overrides.trae).toEqual({ mcp: join(t.home, 'y.json') });
  });

  it('模型路径：替换文件路径；不受支持的面或 Agent 没有模型文件时报错不写', () => {
    const t = setup();
    const file = agentsTomlPath(t.home);
    expect(t.json('claude-code', 'agent', 'set-path', 'claude-code', 'model', join(t.home, 's.json')).status).toBe('ok');
    expect(buildContext({ agent: 'claude-code', home: t.home, env: sandboxEnv(t.home) }).profile.modelConfig?.filePath).toBe(join(t.home, 's.json'));
    const before = readFileSync(file, 'utf8');
    expect(t.json('claude-code', 'agent', 'set-path', 'trae', 'instructions', 'x').status).toBe('unsupported-facet');
    expect(t.json('claude-code', 'agent', 'set-path', 'copilot', 'model', 'x.json').status).toBe('unsupported-facet');
    expect(readFileSync(file, 'utf8')).toBe(before);
  });
});

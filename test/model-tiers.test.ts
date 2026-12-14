// scene-model 任务 5.5：模型档位与预设（design D7）。
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { afterAll, describe, expect, it } from 'vitest';
import { buildContext } from '../src/sdk/context.js';
import { readAgentConfig } from '../src/scenes/agent-config.js';
import { writeAgentConfigV2 } from '../src/scenes/load.js';
import { updateWorkbench, workbenchPath } from '../src/scenes/store.js';
import { BUILTIN_PRESETS, defaultPreset, resolveModel } from '../src/scenes/tiers.js';
import { cli } from './_cli.js';
import { buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('预设与换算', () => {
  it('内置 claude 预设；openai、gemini、custom 全部留空', () => {
    expect(BUILTIN_PRESETS.claude).toEqual({ lite: 'haiku', standard: 'sonnet', pro: 'opus', fast: 'haiku', max: 'fable' });
    for (const p of ['openai', 'gemini', 'custom']) expect(BUILTIN_PRESETS[p]).toEqual({});
  });

  it('各 Agent 的缺省预设', () => {
    expect(defaultPreset('claude-code')).toBe('claude');
    expect(defaultPreset('codex')).toBe('openai');
    expect(defaultPreset('codebuddy')).toBe('custom');
    expect(defaultPreset('workbuddy')).toBe('custom');
    expect(defaultPreset('gemini')).toBe('custom');
  });

  it('档位按预设换算；Agent 配置的 tier_preset 优先于缺省', () => {
    expect(resolveModel({ model: { tier: 'pro' }, agent: 'claude-code', userPresets: {} })).toEqual({ kind: 'name', name: 'opus', tier: 'pro', preset: 'claude' });
    expect(resolveModel({ model: { tier: 'pro' }, agent: 'codex', tierPreset: 'claude', userPresets: {} })).toMatchObject({ kind: 'name', name: 'opus', preset: 'claude' });
  });

  it('用户预设覆盖内置（按档位），也可以新增预设', () => {
    const userPresets = { claude: { pro: 'claude-opus-5-5' }, openai: { pro: 'o3' }, mine: { lite: 'x' } };
    expect(resolveModel({ model: { tier: 'pro' }, agent: 'claude-code', userPresets })).toMatchObject({ name: 'claude-opus-5-5' });
    expect(resolveModel({ model: { tier: 'lite' }, agent: 'claude-code', userPresets })).toMatchObject({ name: 'haiku' });
    expect(resolveModel({ model: { tier: 'pro' }, agent: 'codex', userPresets })).toMatchObject({ name: 'o3' });
    expect(resolveModel({ model: { tier: 'lite' }, agent: 'codex', tierPreset: 'mine', userPresets })).toMatchObject({ name: 'x' });
  });

  it('模型名优先于档位', () => {
    expect(resolveModel({ model: { tier: 'pro', name: 'opus-x' }, agent: 'claude-code', userPresets: {} })).toEqual({ kind: 'name', name: 'opus-x' });
  });

  it('档位未映射时为 tier-unmapped，不取近似；没有模型时为 none', () => {
    expect(resolveModel({ model: { tier: 'pro' }, agent: 'codex', userPresets: {} })).toEqual({ kind: 'tier-unmapped', tier: 'pro', preset: 'openai' });
    expect(resolveModel({ model: { tier: 'pro' }, agent: 'x', tierPreset: 'nope', userPresets: {} })).toEqual({ kind: 'tier-unmapped', tier: 'pro', preset: 'nope' });
    expect(resolveModel({ agent: 'claude-code', userPresets: {} })).toEqual({ kind: 'none' });
  });
});

describe('三种写入形状', () => {
  function setup() {
    const home = mkdtempSync(join(tmpdir(), 'mt-'));
    dirs.push(home);
    buildFixture('multi-diff', home);
    for (const d of ['.codebuddy']) mkdirSync(join(home, d), { recursive: true });
    const run = (agent: string, ...args: string[]) => cli(args, { home, cwd: home, env: sandboxEnv(home, agent) });
    expect(run('workbuddy', 'migrate', '--apply').code).toBe(0);
    updateWorkbench(workbenchPath(home), (w) => {
      w.scenes.work.model = { tier: 'pro' };
      w.tierPresets = { openai: { pro: 'o3' }, custom: { pro: 'deepseek-v3' } };
    });
    const ctx = (agent: string) => buildContext({ agent, home, env: sandboxEnv(home) });
    return { home, run, ctx };
  }

  it('claude-settings：settings.json 的 model', () => {
    const { run, ctx } = setup();
    run('claude-code', 'use', 'work');
    expect(JSON.parse(readFileSync(ctx('claude-code').profile.modelConfig!.filePath!, 'utf8')).model).toBe('opus');
  });

  it('codebuddy-models：models.json 的 models 与 availableModels', () => {
    const { run, ctx } = setup();
    run('workbuddy', 'use', 'work');
    const doc = JSON.parse(readFileSync(ctx('workbuddy').profile.modelConfig!.filePath!, 'utf8'));
    expect(doc.availableModels).toEqual(['deepseek-v3']);
    expect(doc.models).toEqual([{ id: 'deepseek-v3', name: 'deepseek-v3' }]);
  });

  it('codex-toml：config.toml 顶层 model', () => {
    const { run, ctx } = setup();
    run('codex', 'use', 'work');
    expect((parse(readFileSync(ctx('codex').profile.modelConfig!.filePath!, 'utf8')) as any).model).toBe('o3');
  });

  it('未映射：跳过模型投影并标出', () => {
    const { home, run, ctx } = setup();
    updateWorkbench(workbenchPath(home), (w) => void (w.tierPresets = {}));
    const settings = ctx('codex').profile.modelConfig!.filePath!;
    const r = run('codex', 'use', 'work');
    expect(r.out).toContain('tier-unmapped');
    expect(JSON.parse(run('codex', 'use', 'work', '--json').out).data.agents[0].modelStatus).toBe('tier-unmapped');
    expect(() => readFileSync(settings, 'utf8')).toThrow();
  });

  it('覆盖里的模型名优先', () => {
    const { run, ctx } = setup();
    const c = ctx('claude-code');
    const f = readAgentConfig(c.paths.configFile);
    if (f.kind !== 'v2') throw new Error('未迁移');
    f.config.overrides.work = { ...f.config.overrides.work, model: { name: 'sonnet-x' } };
    writeAgentConfigV2(c.paths.configFile, f.config);
    run('claude-code', 'use', 'work');
    expect(JSON.parse(readFileSync(c.profile.modelConfig!.filePath!, 'utf8')).model).toBe('sonnet-x');
  });

  it('tier_preset 由 Agent 配置给出', () => {
    const { run, ctx } = setup();
    const c = ctx('claude-code');
    const f = readAgentConfig(c.paths.configFile);
    if (f.kind !== 'v2') throw new Error('未迁移');
    writeAgentConfigV2(c.paths.configFile, { ...f.config, tier_preset: 'openai' });
    run('claude-code', 'use', 'work');
    expect(JSON.parse(readFileSync(c.profile.modelConfig!.filePath!, 'utf8')).model).toBe('o3');
    void writeFileSync;
  });
});

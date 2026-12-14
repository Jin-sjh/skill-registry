// 旧 profiles.ts / agent.ts 的行为，C6 起改由显式 home 的接口给出（adapters/load.ts 的 profileFor、
// agents/resolve.ts 的 builtinOrder 与 resolveDefaultAgent、sdk/context.ts 的 buildContext）。
// 全部在临时 home 下计算，不读取真实用户目录。
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { profileFor } from '../src/adapters/load.js';
import { builtinOrder, resolveDefaultAgent } from '../src/agents/resolve.js';
import { defaultConfig, resolveRegistryDir } from '../src/config.js';
import { buildContext } from '../src/sdk/context.js';

const HOME = mkdtempSync(join(tmpdir(), 'profiles-'));
afterAll(() => rmSync(HOME, { recursive: true, force: true }));
const resolveProfile = (name: string) => profileFor(name, HOME);

describe('profiles', () => {
  it('内置 profile 基本字段', () => {
    const claude = resolveProfile('claude-code');
    expect(claude.name).toBe('claude-code');
    expect(claude.viewDir).toBe(join(HOME, '.claude', 'skills'));
    expect(claude.projectViewName).toBe('.claude');
    expect(claude.skillMarker).toBe('SKILL.md');
    expect(claude.viewFormat).toBe('native');
  });

  it('alias 映射 claude -> claude-code', () => {
    expect(resolveProfile('claude').name).toBe('claude-code');
  });

  it('未知 agent 回退到模板推导', () => {
    const unknown = resolveProfile('my-tool');
    expect(unknown.name).toBe('my-tool');
    expect(unknown.viewDir).toBe(join(HOME, '.my-tool', 'skills'));
    expect(unknown.viewFormat).toBe('native');
  });

  it('没有显式指定、也没有检测到任何 Agent 时默认 workbuddy', () => {
    expect(resolveDefaultAgent({ argv: ['node', 'x'], env: {}, home: HOME })).toEqual({ name: 'workbuddy', source: 'default' });
  });

  it('共享 registry 默认指向 <home>/.skills-registry', () => {
    const p = buildContext({ agent: 'workbuddy', home: HOME, env: {} }).paths;
    expect(resolveRegistryDir(p, defaultConfig())).toBe(join(HOME, '.skills-registry'));
  });

  it('share_registry=false 时退回专属 registry', () => {
    const p = buildContext({ agent: 'workbuddy', home: HOME, env: {} }).paths;
    expect(resolveRegistryDir(p, { ...defaultConfig(), share_registry: false })).toBe(p.registryDir);
  });

  it('视图路径使用 profile 的 projectViewName', () => {
    const p = buildContext({ agent: 'workbuddy', home: HOME, env: {} }).paths;
    expect(p.projectViewName).toBe('.workbuddy');
    expect(p.viewDir).toBe(join(HOME, '.workbuddy', 'skills'));
  });

  it('codebuddy 具备 MCP 与模型投影元数据', () => {
    const codebuddy = resolveProfile('codebuddy');
    expect(codebuddy.mcpConfigPaths).toEqual({
      project: '.mcp.json',
      user: join(HOME, '.codebuddy', '.mcp.json'),
    });
    expect(codebuddy.modelConfig?.kind).toBe('file');
    expect(codebuddy.modelConfig?.shape).toBe('codebuddy-models');
    expect(codebuddy.modelConfig?.path).toBe('.codebuddy/models.json');
    expect(codebuddy.modelConfig?.filePath).toBe(join(HOME, '.codebuddy', 'models.json'));
  });

  it('workbuddy 同源具备 MCP 与模型投影元数据', () => {
    const wb = resolveProfile('workbuddy');
    expect(wb.mcpConfigPaths?.project).toBe('.mcp.json');
    expect(wb.modelConfig?.shape).toBe('codebuddy-models');
  });

  it('claude-code 模型为 settings.json 单值字段', () => {
    const claude = resolveProfile('claude-code');
    expect(claude.modelConfig?.shape).toBe('claude-settings');
    expect(claude.modelConfig?.field).toBe('model');
    expect(claude.mcpConfigPaths?.user).toBe(join(HOME, '.claude.json'));
  });

  it('copilot 模型为 ui-only 降级', () => {
    const copilot = resolveProfile('copilot');
    expect(copilot.modelConfig?.kind).toBe('ui-only');
    expect(copilot.mcpConfigPaths?.project).toBe('.mcp.json');
  });

  it('未配置 MCP/模型的 agent 元数据为 undefined', () => {
    const gemini = resolveProfile('gemini'); // codex 自 scene-model 5.4 起有 TOML 投影，改用 gemini
    expect(gemini.mcpConfigPaths).toBeUndefined();
    expect(gemini.modelConfig).toBeUndefined();
  });

  it('builtinOrder 返回内置名单且顺序固定，修改返回值不影响内部', () => {
    const names = builtinOrder();
    expect(names).toEqual(['workbuddy', 'codebuddy', 'claude-code', 'codex', 'gemini', 'copilot', 'trae']);
    names.push('x');
    expect(builtinOrder()).not.toContain('x');
  });
});

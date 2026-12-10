import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AGENT_NAME, AGENT_PROFILE } from '../src/agent.js';
import { builtinAgentNames, resolveProfile } from '../src/profiles.js';
import { PROJECT_VIEW_NAME, REGISTRY_DIR, SHARED_REGISTRY_DIR, VIEW_DIR, loadConfig, resolveRegistryDir } from '../src/legacy/compat.js';

const HOME = homedir();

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

  it('默认 agent 为 workbuddy', () => {
    expect(AGENT_NAME).toBe('workbuddy');
    expect(AGENT_PROFILE.name).toBe('workbuddy');
  });

  it('共享 registry 默认指向 SHARED_REGISTRY_DIR', () => {
    const reg = resolveRegistryDir(loadConfig());
    expect(reg).toBe(SHARED_REGISTRY_DIR);
  });

  it('share_registry=false 时退回专属 registry', () => {
    const reg = resolveRegistryDir({ ...loadConfig(), share_registry: false });
    expect(reg).toBe(REGISTRY_DIR);
  });

  it('视图路径使用 profile 的 projectViewName', () => {
    expect(PROJECT_VIEW_NAME).toBe('.workbuddy');
    expect(VIEW_DIR).toBe(join(HOME, '.workbuddy', 'skills'));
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
    const codex = resolveProfile('codex');
    expect(codex.mcpConfigPaths).toBeUndefined();
    expect(codex.modelConfig).toBeUndefined();
  });

  it('builtinAgentNames 返回内置名单且顺序固定，修改返回值不影响内部', () => {
    const names = builtinAgentNames();
    expect(names).toEqual(['workbuddy', 'codebuddy', 'claude-code', 'codex', 'gemini', 'copilot', 'trae']);
    names.push('x');
    expect(builtinAgentNames()).not.toContain('x');
  });

});

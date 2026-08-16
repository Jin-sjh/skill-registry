import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AGENT_NAME, AGENT_PROFILE } from '../src/agent.js';
import { resolveProfile } from '../src/profiles.js';
import { PROJECT_VIEW_NAME, REGISTRY_DIR, SHARED_REGISTRY_DIR, VIEW_DIR, loadConfig, resolveRegistryDir } from '../src/config.js';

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

});

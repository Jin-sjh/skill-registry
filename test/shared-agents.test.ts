// registry-foundation C2 任务 3.3：共用同一注册表的 Agent 汇总（design D7、D11；供 uninstall、list、why、store orphans 共用）。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveProjectConfig } from '../src/config.js';
import { buildContext } from '../src/sdk/context.js';
import { createClient } from '../src/sdk/index.js';
import { sharedAgents } from '../src/service/shared-agents.js';
import { skillMd } from './_zip.js';

let base: string;
let home: string;
let project: string;
let registry: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sr-shared-'));
  home = join(base, 'home');
  project = join(base, 'proj');
  mkdirSync(join(project, '.git'), { recursive: true });
  registry = join(home, '.skills-registry');
  for (const [name, version] of [
    ['alpha', '1.0.0'],
    ['alpha', '1.1.0'],
    ['beta', '1.0.0'],
  ]) {
    mkdirSync(join(registry, name, version), { recursive: true });
    writeFileSync(join(registry, name, version, 'SKILL.md'), skillMd(name, version));
  }
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const client = (agent: string, projectRoot?: string) => createClient({ agent, home, projectRoot, env: {} });
const ctxOf = (agent: string, projectRoot?: string) => buildContext({ agent, home, projectRoot, env: {} });
const versions = (skills: Array<{ name: string; version: string }>) => skills.map((s) => `${s.name}@${s.version}`).sort();

describe('sharedAgents', () => {
  it('当前 Agent 没有配置时也计入，用默认配置', () => {
    const v = sharedAgents(ctxOf('claude-code'));
    expect(v.registry).toBe(registry);
    expect(v.agents.map((a) => a.name)).toEqual(['claude-code']);
    expect(v.agents[0]).toMatchObject({ current: true, viewDir: join(home, '.claude', 'skills') });
    expect(v.agents[0].scenes.map((s) => s.scene)).toEqual(['general']);
    expect(v.project).toBeUndefined();
  });

  it('配置存在且共用注册表的其他 Agent 计入，给出全部场景的解析结果', () => {
    const codex = client('codex');
    codex.settings.set({ mode: 'strict' });
    codex.scene.create('work');
    codex.scene.add('alpha@1.0.0', { scene: 'work' });
    codex.scene.add('beta', { scene: 'general' });

    const v = sharedAgents(ctxOf('claude-code'));
    expect(v.agents.map((a) => a.name).sort()).toEqual(['claude-code', 'codex']);
    const c = v.agents.find((a) => a.name === 'codex')!;
    expect(c).toMatchObject({ current: false, configFile: codex.context.paths.configFile, viewDir: join(home, '.codex', 'skills') });
    const byScene = Object.fromEntries(c.scenes.map((s) => [s.scene, versions(s.skills)]));
    expect(byScene).toEqual({ general: ['beta@1.0.0'], work: ['alpha@1.0.0'] });
    expect(c.scenes.find((s) => s.scene === 'work')!.skills[0].dir).toBe(join(registry, 'alpha', '1.0.0'));
  });

  it('share_registry = false 的 Agent 不计入；当前 Agent 自己不共用时只剩自己', () => {
    const codex = client('codex');
    codex.settings.set({ shareRegistry: false });
    expect(sharedAgents(ctxOf('claude-code')).agents.map((a) => a.name)).toEqual(['claude-code']);

    client('claude-code').settings.set({ mode: 'strict' });
    const v = sharedAgents(ctxOf('codex'));
    expect(v.registry).toBe(codex.context.paths.registryDir);
    expect(v.agents.map((a) => a.name)).toEqual(['codex']);
  });

  it('别名与大小写归一化：同一个 Agent 只出现一次', () => {
    client('codex').settings.set({ mode: 'strict' });
    for (const name of ['claude', 'CLAUDE-CODE', 'Claude-Code']) {
      const v = sharedAgents(ctxOf(name));
      expect(v.agents.filter((a) => a.current).map((a) => a.name)).toEqual(['claude-code']);
      expect(v.agents.map((a) => a.name).sort()).toEqual(['claude-code', 'codex']);
    }
  });

  it('当前项目的 .skills.toml 一并计入，并给出各 Agent 的项目视图目录', () => {
    client('claude-code').settings.set({ mode: 'strict' });
    saveProjectConfig(project, { inherit_global: true, scenes: { general: { project: ['alpha@1.1.0'] }, work: { project: ['beta'] } } });
    const v = sharedAgents(ctxOf('claude-code', project));
    expect(v.project).toMatchObject({ root: project, configFile: join(project, '.skills.toml') });
    expect(Object.fromEntries(v.project!.scenes.map((s) => [s.scene, versions(s.skills)]))).toEqual({
      general: ['alpha@1.1.0'],
      work: ['beta@1.0.0'],
    });
    expect(v.agents[0].projectViewDir).toBe(join(project, '.claude', 'skills'));
  });

  it('有项目根但没有 .skills.toml：project 为空，仍给出项目视图目录', () => {
    const v = sharedAgents(ctxOf('claude-code', project));
    expect(v.project).toBeUndefined();
    expect(v.agents[0].projectViewDir).toBe(join(project, '.claude', 'skills'));
  });
});

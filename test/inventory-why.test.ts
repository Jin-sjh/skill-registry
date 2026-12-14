// registry-foundation C4 任务 5.3：why（规格 skill-inventory“why 说明技能的来源与去向”“why 区分找不到的原因”）。
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveProjectConfig } from '../src/config.js';
import { buildContext } from '../src/sdk/context.js';
import { createClient } from '../src/sdk/index.js';
import { cli, makeCwd } from './_cli.js';
import { skillMd } from './_zip.js';

let base: string;
let home: string;
let cwd: string;
let registry: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sr-why-'));
  home = join(base, 'home');
  cwd = makeCwd(base);
  registry = join(home, '.skills-registry');
  plant('demo', '1.0.0');
  plant('demo', '0.9.0');
  plant('alpha', '1.0.0', ['demo@^1.0.0']);
  plant('lonely', '1.0.0');
  mkdirSync(join(home, '.claude'), { recursive: true });
  client('claude-code').settings.set({ mode: 'strict', link: 'copy' });
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

function plant(name: string, version: string, deps: string[] = []): string {
  const dir = join(registry, name, version);
  mkdirSync(dir, { recursive: true });
  const md = skillMd(name, version);
  writeFileSync(join(dir, 'SKILL.md'), deps.length ? md.replace('---\n\n', `depends_on: [${deps.map((d) => `"${d}"`).join(', ')}]\n---\n\n`) : md);
  return dir;
}
function client(agent: string, projectRoot?: string) {
  return createClient({ agent, home, projectRoot, env: {} });
}
const AGENT = ['--agent', 'claude-code'];
const run = (...args: string[]) => cli([...AGENT, ...args], { home, cwd });
const configFile = (agent: string): string => buildContext({ agent, home, env: {} }).paths.configFile;

describe('why 说明技能的来源与去向', () => {
  it('版本、来源、订阅它的场景与真实的来源配置、Agent 状态', () => {
    client('claude-code').scene.add('demo');
    const codex = client('codex');
    codex.settings.set({ mode: 'strict', link: 'copy' });
    codex.scene.create('work');
    codex.scene.add('demo@0.9.0', { scene: 'work' });

    const r = client('claude-code').registry.why('demo');
    expect(r).toMatchObject({ status: 'ok', name: 'demo', registry, effective: true });
    if (r.status !== 'ok') return;
    expect(r.versions.map((v) => v.version)).toEqual(['0.9.0', '1.0.0']);
    expect(r.versions[1]).toMatchObject({ dir: join(registry, 'demo', '1.0.0'), source: null, dependsOn: [] });
    // scene-model 任务 7.8：第一次写入即迁移，场景是共享定义（来源配置为共享场景文件）：
    // codex 建的 work 对 claude-code 同样可见；codex 的 general 为严格模式下的空覆盖，不订阅 demo
    const wb = join(home, '.config', 'skills', 'workbench.toml');
    expect(r.subscriptions).toEqual([
      { owner: 'claude-code', kind: 'global', scene: 'general', version: '1.0.0', configFile: wb, implicit: false },
      { owner: 'claude-code', kind: 'global', scene: 'work', version: '0.9.0', configFile: wb, implicit: false },
      { owner: 'codex', kind: 'global', scene: 'work', version: '0.9.0', configFile: wb, implicit: false },
    ]);
    expect(r.agents).toMatchObject([{ agent: 'claude-code', version: '1.0.0', scope: 'global', state: 'copy' }]);

    const out = run('why', 'demo').out;
    expect(out).toContain(`来源配置: ${wb}`);
    expect(out).not.toContain('(未知)');
    expect(out).toContain('demo@1.0.0  来源: 未知');
    expect(out).toContain('codex 的全局场景 work → demo@0.9.0');
    expect(out).toContain('claude-code(copy)');
    expect(out).toContain('在当前 Agent（claude-code）生效: demo@1.0.0');
  });

  it('当前项目的订阅一并列出', () => {
    saveProjectConfig(cwd, { inherit_global: true, scenes: { general: { project: ['lonely'] } } });
    const r = client('claude-code', cwd).registry.why('lonely');
    expect(r.status === 'ok' && r.subscriptions).toEqual([
      { owner: cwd, kind: 'project', scene: 'general', version: '1.0.0', configFile: join(cwd, '.skills.toml'), implicit: false },
    ]);
    expect(run('why', 'lonely').out).toContain(`来源配置: ${join(cwd, '.skills.toml')}`);
  });

  it('依赖与被依赖', () => {
    const demo = client('claude-code').registry.why('demo');
    expect(demo.status === 'ok' && demo.dependents).toEqual([{ name: 'alpha', version: '1.0.0', range: 'demo@^1.0.0' }]);
    const alpha = client('claude-code').registry.why('alpha');
    expect(alpha.status === 'ok' && alpha.versions[0].dependsOn).toEqual(['demo@^1.0.0']);
    expect(run('why', 'demo').out).toContain('依赖它的技能: alpha@1.0.0');
    expect(run('why', 'alpha').out).toContain('depends_on: demo@^1.0.0');
  });

  it('宽松模式的空订阅选中全部：标明不是显式订阅', () => {
    client('claude-code').settings.set({ mode: 'lenient' });
    const r = client('claude-code').registry.why('lonely');
    expect(r.status === 'ok' && r.subscriptions[0]).toMatchObject({ scene: 'general', implicit: true });
    expect(run('why', 'lonely').out).toContain('宽松模式');
  });
});

describe('why 区分找不到的原因', () => {
  it('注册表没有', () => {
    expect(client('claude-code').registry.why('nope')).toEqual({ status: 'not-in-registry', name: 'nope', registry });
    const r = run('why', 'nope');
    expect(r.code).toBe(0);
    expect(r.err).toContain('注册表没有 nope');
  });

  it('注册表有，但没有任何场景订阅', () => {
    expect(client('claude-code').registry.why('lonely')).toMatchObject({ status: 'ok', effective: false, reason: 'not-subscribed' });
    expect(run('why', 'lonely').out).toContain('未生效: 注册表有，但没有任何场景订阅');
  });

  it('订阅了但视图未生效：给出实际状态', () => {
    client('claude-code').scene.add('demo');
    const entry = join(home, '.claude', 'skills', 'demo');
    rmSync(entry, { recursive: true, force: true });
    symlinkSync(join(base, 'gone'), entry, process.platform === 'win32' ? 'junction' : 'dir');
    expect(client('claude-code').registry.why('demo')).toMatchObject({ effective: false, reason: 'not-linked', viewState: 'dangling' });
    expect(run('why', 'demo').out).toContain('未生效: 已订阅，视图中为 dangling');
  });

  it('只被别的 Agent 或非激活场景订阅：说明不在当前 Agent 的激活场景里', () => {
    // scene-model 任务 7.8：场景共享后，“别的 Agent 的激活场景”即共享定义，这里用 codex 的非激活场景
    const codex = client('codex');
    codex.settings.set({ mode: 'strict', link: 'copy' });
    codex.scene.create('other');
    codex.scene.add('lonely', { scene: 'other' });
    expect(client('claude-code').registry.why('lonely')).toMatchObject({ effective: false, reason: 'not-active' });
    expect(run('why', 'lonely').out).toContain('未生效: 已有场景订阅，但不在当前 Agent 的激活场景里');
  });

  it('SDK 的 scene.why 不变', () => {
    client('claude-code').scene.add('demo');
    expect(client('claude-code').scene.why('demo')).toEqual([
      { name: 'demo', version: '1.0.0', scope: 'global', sourceConfig: configFile('claude-code'), dir: join(registry, 'demo', '1.0.0'), dependsOn: [] },
    ]);
  });
});

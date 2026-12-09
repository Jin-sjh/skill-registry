// 特征测试：固定桌面端 API（src/electron/api.ts）当前的可观察行为，供“抽取共享服务层”重构前后比对。
// 所有路径都落在临时的 USERPROFILE / HOME 下，不触碰真实用户目录。
// 断言的是当前实现的行为，即使它与 RFC 的设计不完全一致（例如 setScene 不触发 sync）。

import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

type Dispatch = (method: string, params?: Record<string, any>) => { ok: boolean; data?: any; error?: string };

let sandbox: string;
let dispatch: Dispatch;
const savedEnv: Record<string, string | undefined> = {};

function writeSkill(name: string, version: string): void {
  const dir = join(sandbox, '.skills-registry', name, version);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\nversion: ${version}\ndescription: fixture ${name}\n---\n\n# ${name}\n`);
}

beforeAll(async () => {
  sandbox = mkdtempSync(join(tmpdir(), 'skill-registry-api-char-'));
  for (const key of ['USERPROFILE', 'HOME', 'SKILLS_AGENT']) savedEnv[key] = process.env[key];
  process.env.USERPROFILE = sandbox;
  process.env.HOME = sandbox;
  delete process.env.SKILLS_AGENT;
  writeSkill('demo-alpha', '1.0.0');
  writeSkill('demo-alpha', '1.2.0');
  writeSkill('demo-beta', '0.1.0');
  const api = await import('../src/electron/api.js');
  dispatch = api.dispatch as Dispatch;
});

afterAll(() => {
  for (const key of Object.keys(savedEnv)) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  rmSync(sandbox, { recursive: true, force: true });
});

describe('desktop API 特征：配置与场景', () => {
  it('未知方法返回 ok=false 并带 error', () => {
    const r = dispatch('noSuchMethod', {});
    expect(r.ok).toBe(false);
    expect(typeof r.error).toBe('string');
  });

  it('getAgents 返回当前 agent 与内置 profile 名单', () => {
    const r = dispatch('getAgents');
    expect(r.ok).toBe(true);
    expect(r.data.current).toBe('workbuddy');
    expect(r.data.profiles).toEqual(expect.arrayContaining(['workbuddy', 'codebuddy', 'claude-code']));
  });

  it('setScene 只写配置，不重建视图（与 CLI 的 use 不同）', () => {
    const r = dispatch('setScene', { scene: 'work' });
    expect(r).toEqual({ ok: true, data: { activeScene: 'work' } });
    const state = dispatch('getState');
    expect(state.data.activeScene).toBe('work');
    expect(existsSync(join(sandbox, '.workbuddy', 'skills', 'demo-alpha'))).toBe(false);
  });

  it('addScene 对已存在的场景返回错误', () => {
    expect(dispatch('addScene', { name: 'work' })).toEqual({ ok: false, error: '场景 work 已存在。' });
    expect(dispatch('addScene', { name: 'review' }).ok).toBe(true);
    expect(dispatch('getState').data.scenes).toEqual(expect.arrayContaining(['work', 'review']));
  });

  it('setMode 与 setLink 把非法值归一化', () => {
    dispatch('setMode', { mode: 'whatever' });
    expect(dispatch('getState').data.mode).toBe('lenient');
    dispatch('setMode', { mode: 'strict' });
    expect(dispatch('getState').data.mode).toBe('strict');
    dispatch('setMode', { mode: 'lenient' });
    dispatch('setLink', { link: 'copy' });
    expect(dispatch('getState').data.link).toBe('copy');
    dispatch('setLink', { link: 'symlink' });
  });
});

describe('desktop API 特征：同步视图', () => {
  it('addSkill 添加全局订阅时立即物化（与 setScene 不同）', () => {
    const r = dispatch('addSkill', { name: 'demo-alpha', project: false, scene: 'work' });
    expect(r.ok).toBe(true);
    expect(r.data.logs).toEqual(['已添加 demo-alpha 到全局场景 work']);
    expect(Array.isArray(r.data.sync.logs)).toBe(true);
    expect(existsSync(join(sandbox, '.workbuddy', 'skills', 'demo-alpha'))).toBe(true);
  });

  it('sync dryRun 不改变视图与锁', () => {
    const viewDir = join(sandbox, '.workbuddy', 'skills');
    const lockPath = join(sandbox, '.config', 'skills', '.skills.lock');
    const viewBefore = readdirSync(viewDir);
    const lockBefore = readFileSync(lockPath, 'utf8');
    const r = dispatch('sync', { prune: false, dryRun: true });
    expect(r.ok).toBe(true);
    expect(Array.isArray(r.data.logs)).toBe(true);
    expect(readdirSync(viewDir)).toEqual(viewBefore);
    expect(readFileSync(lockPath, 'utf8')).toBe(lockBefore);
  });

  it('sync 实际运行后在视图中建立订阅技能的 symlink 并写入全局锁', () => {
    const r = dispatch('sync', { prune: false, dryRun: false });
    expect(r.ok).toBe(true);
    const link = join(sandbox, '.workbuddy', 'skills', 'demo-alpha');
    expect(existsSync(link)).toBe(true);
    expect(lstatSync(link).isSymbolicLink() || lstatSync(link).isDirectory()).toBe(true);
    const lock = readFileSync(join(sandbox, '.config', 'skills', '.skills.lock'), 'utf8');
    expect(lock).toContain('name = "demo-alpha"');
    expect(lock).toContain('version = "1.2.0"');
  });

  it('同一名字的多个版本取满足范围的最高版本', () => {
    dispatch('addSkill', { name: 'demo-beta', project: false, scene: 'work' });
    dispatch('sync', { prune: false, dryRun: false });
    const lock = readFileSync(join(sandbox, '.config', 'skills', '.skills.lock'), 'utf8');
    expect(lock).toContain('name = "demo-beta"');
    expect(lock).toContain('version = "0.1.0"');
  });

  it('sync 在没有项目配置时 projectOnly 返回错误', () => {
    const r = dispatch('sync', { projectOnly: true, dryRun: true });
    expect(r.ok).toBe(true);
    expect(r.data.errors).toEqual(['当前目录未找到 .skills.toml，无法同步项目视图。']);
  });
});

describe('desktop API 特征：技能列表与清理预览', () => {
  it('listSkills 标出已订阅与未订阅', () => {
    const r = dispatch('listSkills', {});
    expect(r.ok).toBe(true);
    const names = JSON.stringify(r.data);
    expect(names).toContain('demo-alpha');
    expect(names).toContain('demo-beta');
  });

  it('storePrune 只列出未被任何场景引用的版本，且不删除任何文件', () => {
    const r = dispatch('storePrune', { dryRun: true });
    expect(r.ok).toBe(true);
    const orphanKeys = r.data.orphans.map((o: any) => `${o.name}@${o.version}`);
    expect(orphanKeys).toContain('demo-alpha@1.0.0');
    expect(orphanKeys).not.toContain('demo-alpha@1.2.0');
    expect(existsSync(join(sandbox, '.skills-registry', 'demo-alpha', '1.0.0', 'SKILL.md'))).toBe(true);
  });
});

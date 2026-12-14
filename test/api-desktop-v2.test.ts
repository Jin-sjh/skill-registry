// desktop-ui-v2 任务 1.1、1.2：新 IPC 方法的清单与返回形状；旧方法名不再被接受。所有路径落在临时 HOME 下。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readWorkbench, workbenchPath } from '../src/scenes/workbench.js';
import { cli } from './_cli.js';
import { sandboxEnv } from './fixtures/scene-legacy/build.js';

type Res = { ok: boolean; data?: any; error?: string };
type Dispatch = (method: string, params?: Record<string, any>) => Promise<Res>;

let sandbox: string;
let dispatch: Dispatch;
const saved: Record<string, string | undefined> = {};
const wb = () => readWorkbench(workbenchPath(sandbox))!;

beforeAll(async () => {
  sandbox = mkdtempSync(join(tmpdir(), 'api-v2-'));
  const env = sandboxEnv(sandbox);
  for (const [k, v] of Object.entries(env)) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  for (const [name, v] of [['demo-alpha', '1.0.0'], ['demo-beta', '1.0.0']]) {
    const dir = join(sandbox, '.skills-registry', name, v);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\nversion: ${v}\ndescription: x\n---\n`);
  }
  const api = await import('../src/electron/api.js');
  dispatch = api.dispatch as Dispatch;
  // 先建立旧结构，再迁移，得到已迁移的沙箱
  expect(cli(['init', '--apply'], { home: sandbox, cwd: sandbox, env: sandboxEnv(sandbox, 'workbuddy') }).code).toBe(0);
  expect(cli(['migrate', '--apply'], { home: sandbox, cwd: sandbox, env: sandboxEnv(sandbox, 'workbuddy') }).code).toBe(0);
});

afterAll(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(sandbox, { recursive: true, force: true });
});

const NEW_METHODS = [
  'workbench.state', 'workbench.use', 'workbench.sync', 'workbench.init', 'migrate.run', 'migrate.rollback',
  'projects.list', 'projects.add', 'projects.remove',
  'scene.list', 'scene.show', 'scene.add', 'scene.remove', 'scene.rename', 'scene.setModel', 'scene.addMcp', 'scene.removeMcp',
  'scene.addSkill', 'scene.removeSkill', 'scene.capture', 'scene.export', 'scene.import',
  'library.list', 'library.why', 'library.install', 'library.import', 'library.update', 'library.uninstall', 'library.orphans',
  'mcp.list', 'mcp.add', 'mcp.edit', 'mcp.remove',
  'getAgents', 'agents.list', 'agents.setPath', 'settings.get', 'settings.set',
  'health.check', 'health.fix', 'backups.list', 'backups.restore',
];
const OLD_METHODS = [
  'getState', 'setAgent', 'setScene', 'addScene', 'removeScene', 'setMode', 'setLink', 'setShareRegistry', 'init', 'listSkills', 'addSkill',
  'removeSkill', 'sync', 'why', 'doctor', 'storePrune', 'harnessList', 'harnessUse', 'harnessAdd', 'harnessRemove', 'harnessSetModel',
  'harnessSetScene', 'harnessAddMcp', 'harnessRemoveMcp', 'harnessRestore', 'mcpList', 'mcpAdd', 'mcpRemove',
];

describe('方法清单', () => {
  it('旧方法名不再被接受', async () => {
    for (const m of OLD_METHODS) expect(await dispatch(m, {})).toEqual({ ok: false, error: `未知方法: ${m}` });
  });

  it('新方法都已登记（调用不返回“未知方法”）', async () => {
    for (const m of NEW_METHODS) {
      // 写入类方法用不会成功的参数调用，只关心它被识别；setPath 等需要参数的方法返回错误也可以
      const r = await dispatch(m, { dryRun: true, name: '__none__', scene: '__none__', skill: '__none__', ref: '__none__', apply: false });
      expect(r.error ?? '').not.toContain('未知方法');
    }
  });

  it('原型链上的名字不当作方法', async () => {
    expect((await dispatch('constructor', {})).ok).toBe(false);
    expect((await dispatch('__proto__', {})).ok).toBe(false);
  });
});

describe('返回形状与失败转换', () => {
  it('getAgents 保留原有字段', async () => {
    const r = await dispatch('getAgents');
    expect(r.ok).toBe(true);
    expect(Object.keys(r.data).sort()).toEqual(['agents', 'current', 'profiles', 'source']);
  });

  it('workbench.state：每个 Agent 一行、项目列表、迁移提示字段', async () => {
    const r = await dispatch('workbench.state');
    expect(r.ok).toBe(true);
    expect(r.data.migrated).toBe(true);
    expect(r.data.migration).toBeUndefined();
    expect(r.data.agents.length).toBeGreaterThan(0);
    expect(r.data.agents[0]).toHaveProperty('detected');
    expect(r.data.projects).toBeDefined();
  });

  it('业务失败转成 ok:false，data 仍带完整结果', async () => {
    expect((await dispatch('scene.add', { name: 'work' })).ok).toBe(true);
    const dup = await dispatch('scene.add', { name: 'work' });
    expect(dup.ok).toBe(false);
    expect(dup.error).toBeTruthy();
    expect(dup.data.status).toBeDefined();
    const g = await dispatch('scene.remove', { name: 'general' });
    expect(g.ok).toBe(false);
    expect(wb().scenes.general).toBeDefined();
  });

  it('预览类状态不当作失败', async () => {
    const r = await dispatch('workbench.use', { scene: 'work', dryRun: true });
    expect(r.ok).toBe(true);
  });

  it('损坏的共享场景文件：显示解析失败的原因，不抛出', async () => {
    const file = workbenchPath(sandbox);
    const { readFileSync, writeFileSync: write } = await import('node:fs');
    const original = readFileSync(file);
    write(file, '[[[ not toml');
    try {
      for (const m of ['workbench.state', 'scene.list']) {
        const r = await dispatch(m);
        expect(r.ok).toBe(false);
        expect(r.error).toBeTruthy();
      }
    } finally {
      write(file, original);
    }
  });
});

// 由已移除的 api-characterization、api-harness-characterization 迁来的行为（方法名随 IPC 重命名，行为不变）
function snapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(sandbox, p)] = createHash('sha256').update(readFileSync(p)).digest('hex');
    }
  };
  if (existsSync(sandbox)) walk(sandbox);
  return out;
}

describe('迁自旧特征测试的行为', () => {
  it('workbench.sync 的 dryRun 不改变任何文件', async () => {
    const before = snapshot();
    const r = await dispatch('workbench.sync', { dryRun: true, prune: false });
    expect(r.ok).toBe(true);
    expect(snapshot()).toEqual(before);
  });

  it('library.orphans 只读，不删除任何文件', async () => {
    const before = snapshot();
    const r = await dispatch('library.orphans');
    expect(r.ok).toBe(true);
    expect(Array.isArray(r.data)).toBe(true);
    expect(snapshot()).toEqual(before);
  });

  it('mcp：新增、列出、重复被拒绝、删除、删除不存在的被拒绝', async () => {
    const def = { name: 'search', type: 'stdio', command: 'npx', args: ['-y', 'mcp-search'] };
    expect((await dispatch('mcp.add', { def })).ok).toBe(true);
    const list = await dispatch('mcp.list');
    expect(list.ok).toBe(true);
    expect(list.data.map((d: any) => d.name)).toContain('search');
    const dup = await dispatch('mcp.add', { def });
    expect(dup.ok).toBe(false);
    expect((await dispatch('mcp.remove', { name: 'search' })).ok).toBe(true);
    expect((await dispatch('mcp.remove', { name: 'search' })).ok).toBe(false);
  });

  it('workbench.use 的 dryRun 不写文件；场景不存在时被拒绝', async () => {
    const before = snapshot();
    expect((await dispatch('workbench.use', { scene: 'work', dryRun: true })).ok).toBe(true);
    expect(snapshot()).toEqual(before);
    const missing = await dispatch('workbench.use', { scene: 'no-such-scene', dryRun: false });
    expect(missing.ok).toBe(false);
    expect(snapshot()).toEqual(before);
  });
});

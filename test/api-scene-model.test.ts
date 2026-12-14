// scene-model 任务 7.4：桌面端 IPC 在已迁移（共享场景文件存在）时改走新模型；名称与结构不变，
// setScene、addSkill 等保留隐式建场景；结果里不加迁移报告字段（api-characterization 须不改即通过）。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAgentConfig } from '../src/scenes/agent-config.js';
import { readWorkbench, workbenchPath } from '../src/scenes/workbench.js';
import { buildContext } from '../src/sdk/context.js';
import { cli } from './_cli.js';
import { sandboxEnv } from './fixtures/scene-legacy/build.js';

type Dispatch = (method: string, params?: Record<string, any>) => { ok: boolean; data?: any; error?: string };

let sandbox: string;
let dispatch: Dispatch;
const saved: Record<string, string | undefined> = {};
const wb = () => readWorkbench(workbenchPath(sandbox))!;
const agentCfg = () => {
  const f = readAgentConfig(buildContext({ agent: 'workbuddy', home: sandbox, env: sandboxEnv(sandbox) }).paths.configFile);
  if (f.kind !== 'v2') throw new Error('未迁移');
  return f.config;
};

beforeAll(async () => {
  sandbox = mkdtempSync(join(tmpdir(), 'api-sm-'));
  const env = sandboxEnv(sandbox);
  for (const [k, v] of Object.entries(env)) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const dir = join(sandbox, '.skills-registry', 'demo-alpha', '1.0.0');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), '---\nname: demo-alpha\nversion: 1.0.0\ndescription: x\n---\n');
  const api = await import('../src/electron/api.js');
  dispatch = api.dispatch as Dispatch;
  expect(dispatch('addScene', { name: 'work' }).ok).toBe(true); // 旧结构
  expect(cli(['migrate', '--apply'], { home: sandbox, cwd: sandbox, env: sandboxEnv(sandbox, 'workbuddy') }).code).toBe(0);
});

afterAll(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(sandbox, { recursive: true, force: true });
});

describe('桌面端 IPC：已迁移', () => {
  it('setScene：切换当前场景；场景不存在时隐式新建', () => {
    const r = dispatch('setScene', { scene: 'fresh' });
    expect(r).toEqual({ ok: true, data: { activeScene: 'fresh' } });
    expect(wb().scenes.fresh).toEqual({ skills: [], mcp: [], extra: {} });
    expect(agentCfg().active_scene).toBe('fresh');
  });

  it('addScene / removeScene：写共享场景文件；重复名报错', () => {
    expect(dispatch('addScene', { name: 'other' })).toEqual({ ok: true });
    expect(wb().scenes.other).toBeDefined();
    expect(dispatch('addScene', { name: 'other' })).toEqual({ ok: false, error: '场景 other 已存在。' });
    expect(dispatch('removeScene', { name: 'other' })).toEqual({ ok: true });
    expect(wb().scenes.other).toBeUndefined();
  });

  it('addSkill / removeSkill（全局）：改场景的技能；场景不存在时隐式新建', () => {
    const r = dispatch('addSkill', { name: 'demo-alpha', scene: 'implicit' });
    expect(r.ok).toBe(true);
    expect(r.data.logs).toEqual(['已添加 demo-alpha 到全局场景 implicit']);
    expect(wb().scenes.implicit.skills).toEqual(['demo-alpha']);
    const r2 = dispatch('removeSkill', { name: 'demo-alpha', scene: 'implicit' });
    expect(r2.ok).toBe(true);
    expect(wb().scenes.implicit.skills).toEqual([]);
  });

  it('getState、listSkills 可读；结果结构不变（没有多出的字段）', () => {
    const s = dispatch('getState');
    expect(s.ok).toBe(true);
    expect(s.data.scenes).toEqual(expect.arrayContaining(['general', 'work', 'fresh']));
    expect(dispatch('listSkills').ok).toBe(true);
    expect(Object.keys(dispatch('setScene', { scene: 'work' })).sort()).toEqual(['data', 'ok']);
  });

  it('harness 与 MCP 的 IPC 经 client 走新模型', () => {
    expect(dispatch('mcpAdd', { name: 's', type: 'stdio', command: 'npx' }).data.ok).toBe(true);
    expect(wb().mcp.s).toBeDefined();
    expect(dispatch('harnessAdd', { name: 'h' })).toEqual({ ok: true });
    expect(dispatch('harnessAddMcp', { name: 'h', mcpName: 's' })).toEqual({ ok: true });
    expect(wb().scenes.h.mcp).toEqual(['s']);
    expect(dispatch('harnessList').data.harnesses.find((h: any) => h.name === 'h')).toMatchObject({ scene: 'h', mcp: ['s'] });
  });
});

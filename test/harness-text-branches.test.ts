// C0 特征测试：projectMcp / projectModel / harnessRestore 每个输出分支的整句文字（agent-adapter-sdk 任务 1.3）。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { harnessRestore, projectMcp, projectModel } from '../src/harness.js';
import type { AgentProfile } from '../src/adapters/schema.js';
import { profileFor } from '../src/adapters/load.js';
import type { MCPDefinition } from '../src/types.js';

// 旧 profiles.ts 的 resolveProfile（按真实 home 计算路径，只读不写）
const resolveProfile = (name: string) => profileFor(name, homedir());
import { normalizeDeep, normalizer } from './_norm.js';

let root: string;
let norm: (s: string) => string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'harness-text-'));
  norm = normalizer({ '<T>': root });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const DEFS: Record<string, MCPDefinition> = {
  search: { name: 'search', type: 'stdio', command: 'npx', args: ['-y', 'mcp-search'] },
};
const base = () => ({ lockPath: join(root, 'harness.lock') });
const snap = <T>(v: T): T => normalizeDeep(v, norm);

describe('projectMcp 输出文字', () => {
  it('不支持 MCP 的 agent、缺失定义、缺 mcpServers 字段', () => {
    const noMcp = projectMcp({ name: 'h', definitions: DEFS, enabled: [], profile: resolveProfile('gemini'), target: join(root, 'x.json'), dryRun: false, ...base() });
    const target = join(root, 'weird.json');
    writeFileSync(target, JSON.stringify({ other: 1 }));
    const weird = projectMcp({ name: 'h', definitions: DEFS, enabled: ['search', 'ghost'], profile: resolveProfile('codebuddy'), target, dryRun: true, ...base() });
    expect(snap({ noMcp, weird })).toMatchSnapshot();
  });

  it('dry-run 预览、首次写入、备份后再写入、空列表跳过', () => {
    const profile = resolveProfile('codebuddy');
    const target = join(root, '.mcp.json');
    const emptySkip = projectMcp({ name: 'h', definitions: DEFS, enabled: [], profile, target, dryRun: false, ...base() });
    const dry = projectMcp({ name: 'h', definitions: DEFS, enabled: ['search'], profile, target, dryRun: true, ...base() });
    const first = projectMcp({ name: 'h', definitions: DEFS, enabled: ['search'], profile, target, dryRun: false, ...base() });
    const dryRemove = projectMcp({ name: 'h', definitions: DEFS, enabled: [], profile, target, dryRun: true, ...base() });
    const second = projectMcp({ name: 'h', definitions: DEFS, enabled: ['search'], profile, target, dryRun: false, ...base() });
    expect(snap({ emptySkip, dry, first, dryRemove, second })).toMatchSnapshot();
  });

  it('harness.lock 损坏', () => {
    const lock = join(root, 'harness.lock');
    writeFileSync(lock, '{ not json');
    const r = projectMcp({ name: 'h', definitions: DEFS, enabled: ['search'], profile: resolveProfile('codebuddy'), target: join(root, 'm.json'), dryRun: false, lockPath: lock });
    expect(r.errors.length).toBe(1);
    expect(r.actions).toEqual([]);
  });
});

describe('projectModel 输出文字', () => {
  const mk = (shape: 'codebuddy-models' | 'claude-settings' | 'none'): AgentProfile => ({
    ...resolveProfile('workbuddy'),
    name: 'probe',
    modelConfig: { kind: 'file', shape, field: 'model' },
  });

  it('各分支：未配置、ui-only、缺目标、none 形状', () => {
    const none = projectModel({ name: 'h', model: 'm1', profile: resolveProfile('gemini'), dryRun: false, ...base() });
    const ui = projectModel({ name: 'h', model: 'm1', profile: resolveProfile('copilot'), dryRun: false, ...base() });
    const noTarget = projectModel({ name: 'h', model: 'm1', profile: mk('claude-settings'), dryRun: false, ...base() });
    const shapeNone = projectModel({ name: 'h', model: 'm1', profile: mk('none'), target: join(root, 's.json'), dryRun: false, ...base() });
    expect(snap({ none, ui, noTarget, shapeNone })).toMatchSnapshot();
  });

  it('codebuddy-models 与 claude-settings：dry-run、写入、备份后再写入', () => {
    const cb = join(root, 'models.json');
    const cs = join(root, 'settings.json');
    const cbDry = projectModel({ name: 'h', model: 'm1', profile: mk('codebuddy-models'), target: cb, dryRun: true, ...base() });
    const cbFirst = projectModel({ name: 'h', model: 'm1', profile: mk('codebuddy-models'), target: cb, dryRun: false, ...base() });
    const cbSecond = projectModel({ name: 'h', model: 'm2', profile: mk('codebuddy-models'), target: cb, dryRun: false, ...base() });
    const csDry = projectModel({ name: 'h', model: 'm1', profile: mk('claude-settings'), target: cs, dryRun: true, ...base() });
    const csFirst = projectModel({ name: 'h', model: 'm1', profile: mk('claude-settings'), target: cs, dryRun: false, ...base() });
    const csSecond = projectModel({ name: 'h', model: 'm2', profile: mk('claude-settings'), target: cs, dryRun: false, ...base() });
    expect(snap({ cbDry, cbFirst, cbSecond, csDry, csFirst, csSecond })).toMatchSnapshot();
  });
});

describe('harnessRestore 输出文字', () => {
  it('备份不存在与已恢复', () => {
    const missing = harnessRestore(join(root, 'nope'), join(root, 't.json'));
    const bak = join(root, 'f.json.bak.2026-01-01T00-00-00-000Z');
    writeFileSync(bak, '{}');
    mkdirSync(join(root, 'sub'), { recursive: true });
    const restored = harnessRestore(bak, join(root, 'sub', 't.json'));
    expect(snap({ missing, restored })).toMatchSnapshot();
  });
});

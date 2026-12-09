// getAgents 新字段与 setAgent 的行为测试。所有路径都落在临时 HOME 下。

import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Res = { ok: boolean; data?: any; error?: string };

let sandbox: string;
let choiceFile: string;
const savedEnv: Record<string, string | undefined> = {};
const savedArgv = process.argv;

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), 'skill-registry-api-agents-'));
  choiceFile = join(sandbox, 'userdata', 'agent-choice.json');
  for (const key of ['USERPROFILE', 'HOME', 'SKILLS_AGENT', 'SKILLS_AGENT_BY_APP']) savedEnv[key] = process.env[key];
  process.env.USERPROFILE = sandbox;
  process.env.HOME = sandbox;
  delete process.env.SKILLS_AGENT;
  delete process.env.SKILLS_AGENT_BY_APP;
  vi.resetModules();
});

afterEach(() => {
  process.argv = savedArgv;
  for (const key of Object.keys(savedEnv)) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  rmSync(sandbox, { recursive: true, force: true });
  vi.resetModules();
});

async function load() {
  const api = await import('../src/electron/api.js');
  const agents = await import('../src/service/agents.js');
  return { dispatch: api.dispatch as (m: string, p?: Record<string, any>) => Res, agents };
}

function hashTree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[p.slice(dir.length)] = createHash('sha256').update(readFileSync(p)).digest('hex');
    }
  };
  walk(dir);
  return out;
}

describe('getAgents 新字段', () => {
  it('默认：来源 default，current 与 profiles 保持原样，agents 按内置顺序且恰有一个当前项', async () => {
    const { dispatch } = await load();
    const r = dispatch('getAgents');
    expect(r.ok).toBe(true);
    expect(r.data.current).toBe('workbuddy');
    expect(r.data.profiles).toEqual(expect.arrayContaining(['workbuddy', 'codebuddy', 'claude-code']));
    expect(r.data.source).toBe('default');
    const names = r.data.agents.map((a: any) => a.name);
    expect(names.slice(0, 7)).toEqual(['workbuddy', 'codebuddy', 'claude-code', 'codex', 'gemini', 'copilot', 'trae']);
    expect(r.data.agents.filter((a: any) => a.current).map((a: any) => a.name)).toEqual(['workbuddy']);
    for (const a of r.data.agents) expect(typeof a.installed).toBe('boolean');
  });

  it('检测到的目录标为 installed', async () => {
    mkdirSync(join(sandbox, '.codex'));
    const { dispatch } = await load();
    const byName = Object.fromEntries(dispatch('getAgents').data.agents.map((a: any) => [a.name, a]));
    expect(byName['codex'].installed).toBe(true);
    expect(byName['gemini'].installed).toBe(false);
  });

  it('别名 claude：current 原样，agents 中只有 claude-code 为当前项', async () => {
    process.env.SKILLS_AGENT = 'claude';
    const { dispatch } = await load();
    const r = dispatch('getAgents');
    expect(r.data.current).toBe('claude');
    expect(r.data.source).toBe('explicit');
    expect(r.data.agents.filter((a: any) => a.current).map((a: any) => a.name)).toEqual(['claude-code']);
  });

  it('未知名 foo：agents 末尾追加 foo 且为唯一当前项', async () => {
    process.env.SKILLS_AGENT = 'foo';
    const { dispatch } = await load();
    const r = dispatch('getAgents');
    expect(r.data.current).toBe('foo');
    const cur = r.data.agents.filter((a: any) => a.current);
    expect(cur).toHaveLength(1);
    expect(cur[0].name).toBe('foo');
    expect(r.data.agents[r.data.agents.length - 1].name).toBe('foo');
  });

  it('使用 main.ts 设置的启动解析来源', async () => {
    const { dispatch, agents } = await load();
    agents.setStartupResolution({ name: 'workbuddy', source: 'remembered' });
    expect(dispatch('getAgents').data.source).toBe('remembered');
  });
});

describe('setAgent', () => {
  it('成功：只写选择文件，其余文件哈希不变，返回 restart', async () => {
    mkdirSync(join(sandbox, '.claude', 'skills'), { recursive: true });
    writeFileSync(join(sandbox, '.claude', 'skills', 'keep.md'), 'keep');
    writeFileSync(join(sandbox, 'other.txt'), 'other');
    const { dispatch, agents } = await load();
    agents.setChoiceFile(choiceFile);
    const before = hashTree(sandbox);
    const r = dispatch('setAgent', { name: 'claude-code' });
    expect(r).toEqual({ ok: true, data: { restart: true } });
    expect(JSON.parse(readFileSync(choiceFile, 'utf8'))).toEqual({ agent: 'claude-code' });
    const after = hashTree(sandbox);
    const added = Object.keys(after).filter((k) => !(k in before));
    expect(added).toEqual([choiceFile.slice(sandbox.length)]);
    for (const k of Object.keys(before)) expect(after[k]).toBe(before[k]);
  });

  it('非规范名（别名、未知名、非字符串）被拒绝且不写文件', async () => {
    const { dispatch, agents } = await load();
    agents.setChoiceFile(choiceFile);
    for (const name of ['claude', 'ghost', 5, undefined]) {
      const r = dispatch('setAgent', { name });
      expect(r.ok).toBe(false);
      expect(typeof r.error).toBe('string');
    }
    expect(() => statSync(choiceFile)).toThrow();
  });

  it('显式来源被拒绝且不写文件', async () => {
    const { dispatch, agents } = await load();
    agents.setChoiceFile(choiceFile);
    agents.setStartupResolution({ name: 'workbuddy', source: 'explicit' });
    const r = dispatch('setAgent', { name: 'codex' });
    expect(r.ok).toBe(false);
    expect(() => statSync(choiceFile)).toThrow();
  });

  it('未经启动解析、环境变量显式指定时同样被拒绝', async () => {
    process.env.SKILLS_AGENT = 'workbuddy';
    const { dispatch, agents } = await load();
    agents.setChoiceFile(choiceFile);
    expect(dispatch('setAgent', { name: 'codex' }).ok).toBe(false);
  });

  it('选择当前 Agent：不写文件、不重启', async () => {
    const { dispatch, agents } = await load();
    agents.setChoiceFile(choiceFile);
    const r = dispatch('setAgent', { name: 'workbuddy' });
    expect(r).toEqual({ ok: true, data: { restart: false } });
    expect(() => statSync(choiceFile)).toThrow();
  });

  it('写失败返回错误，不要求重启', async () => {
    const { dispatch, agents } = await load();
    mkdirSync(choiceFile, { recursive: true });
    writeFileSync(join(choiceFile, 'x'), 'x');
    agents.setChoiceFile(choiceFile);
    const r = dispatch('setAgent', { name: 'codex' });
    expect(r.ok).toBe(false);
    expect(r.data).toBeUndefined();
  });

  it('未设置选择文件路径时返回错误', async () => {
    const { dispatch } = await load();
    expect(dispatch('setAgent', { name: 'codex' }).ok).toBe(false);
  });
});

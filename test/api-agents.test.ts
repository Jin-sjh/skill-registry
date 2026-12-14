// getAgents 新字段的行为测试（desktop-ui-v2：setAgent 及其测试随“选择并重启”一并移除）。所有路径都落在临时 HOME 下。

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
  return { dispatch: api.dispatch as (m: string, p?: Record<string, any>) => Promise<Res>, agents };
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
    const r = (await dispatch('getAgents'));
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
    const byName = Object.fromEntries((await dispatch('getAgents')).data.agents.map((a: any) => [a.name, a]));
    expect(byName['codex'].installed).toBe(true);
    expect(byName['gemini'].installed).toBe(false);
  });

  it('别名 claude：current 原样，agents 中只有 claude-code 为当前项', async () => {
    process.env.SKILLS_AGENT = 'claude';
    const { dispatch } = await load();
    const r = (await dispatch('getAgents'));
    expect(r.data.current).toBe('claude');
    expect(r.data.source).toBe('explicit');
    expect(r.data.agents.filter((a: any) => a.current).map((a: any) => a.name)).toEqual(['claude-code']);
  });

  it('未知名 foo：agents 末尾追加 foo 且为唯一当前项', async () => {
    process.env.SKILLS_AGENT = 'foo';
    const { dispatch } = await load();
    const r = (await dispatch('getAgents'));
    expect(r.data.current).toBe('foo');
    const cur = r.data.agents.filter((a: any) => a.current);
    expect(cur).toHaveLength(1);
    expect(cur[0].name).toBe('foo');
    expect(r.data.agents[r.data.agents.length - 1].name).toBe('foo');
  });

  it('使用 main.ts 设置的启动解析来源', async () => {
    const { dispatch, agents } = await load();
    agents.setStartupResolution({ name: 'workbuddy', source: 'remembered' });
    expect((await dispatch('getAgents')).data.source).toBe('remembered');
  });
});

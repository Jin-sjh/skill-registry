import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, parse } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentProfile } from '../src/adapters/schema.js';
import {
  explicitAgent,
  getChoiceFile,
  getStartupResolution,
  isInstalled,
  listAgents,
  readChoice,
  resolveStartupAgent,
  setChoiceFile,
  setStartupResolution,
  writeChoice,
} from '../src/service/agents.js';

let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'agents-home-'));
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

function prof(name: string, viewDir: string, aliases: string[] = []): AgentProfile {
  return {
    name,
    registryDir: join(home, `.${name}`, 'skills-registry'),
    viewDir,
    configDir: join(home, '.config', `skills-${name}`),
    projectViewName: `.${name}`,
    skillMarker: 'SKILL.md',
    viewFormat: 'native',
    linkStyle: 'dir',
    aliases,
  };
}

function profiles(): AgentProfile[] {
  return [
    prof('workbuddy', join(home, '.workbuddy', 'skills')),
    prof('claude-code', join(home, '.claude', 'skills'), ['claude']),
    prof('codex', join(home, '.codex', 'skills')),
  ];
}

function listing(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string, rel: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      out.push(r);
      if (e.isDirectory()) walk(join(d, e.name), r);
    }
  };
  walk(dir, '');
  return out.sort();
}

describe('explicitAgent', () => {
  it('--agent <name> 与 --agent=<name> 都算显式', () => {
    expect(explicitAgent(['node', 'x', '--agent', 'codex'], {})).toBe('codex');
    expect(explicitAgent(['node', 'x', '--agent=gemini'], {})).toBe('gemini');
  });

  it('只有 SKILLS_AGENT 时算显式', () => {
    expect(explicitAgent(['node', 'x'], { SKILLS_AGENT: 'trae' })).toBe('trae');
  });

  it('都没有时为 undefined，空值不算', () => {
    expect(explicitAgent(['node', 'x'], {})).toBeUndefined();
    expect(explicitAgent(['node', 'x'], { SKILLS_AGENT: '' })).toBeUndefined();
  });

  it('--agent 缺值时继续看环境变量（与 agent.ts 一致）', () => {
    expect(explicitAgent(['node', 'x', '--agent'], { SKILLS_AGENT: 'trae' })).toBe('trae');
    expect(explicitAgent(['node', 'x', '--agent'], {})).toBeUndefined();
  });

  it('--agent= 与 --agent "" 的空值视为没有参数，且第一个 --agent 决定结果', () => {
    expect(explicitAgent(['node', 'x', '--agent='], { SKILLS_AGENT: 'trae' })).toBe('trae');
    expect(explicitAgent(['node', 'x', '--agent', ''], {})).toBeUndefined();
    expect(explicitAgent(['node', 'x', '--agent=', '--agent', 'codex'], {})).toBeUndefined();
  });

  it('参数优先于环境变量', () => {
    expect(explicitAgent(['node', 'x', '--agent', 'codex'], { SKILLS_AGENT: 'trae' })).toBe('codex');
  });

  it('SKILLS_AGENT 等于应用写下的标记时不算显式', () => {
    expect(explicitAgent(['node', 'x'], { SKILLS_AGENT: 'codex', SKILLS_AGENT_BY_APP: 'codex' })).toBeUndefined();
  });

  it('SKILLS_AGENT 与标记不同时仍算显式', () => {
    expect(explicitAgent(['node', 'x'], { SKILLS_AGENT: 'trae', SKILLS_AGENT_BY_APP: 'codex' })).toBe('trae');
  });

  it('--agent 永远算显式，即使值等于标记', () => {
    expect(explicitAgent(['node', 'x', '--agent', 'codex'], { SKILLS_AGENT: 'codex', SKILLS_AGENT_BY_APP: 'codex' })).toBe('codex');
  });
});

describe('isInstalled / listAgents', () => {
  it('上级目录存在即为已检测到，不创建也不读取内容', () => {
    mkdirSync(join(home, '.claude'));
    mkdirSync(join(home, '.codex'));
    const before = listing(home);
    const res = listAgents(profiles(), 'workbuddy', { home });
    expect(res.filter((a) => a.installed).map((a) => a.name)).toEqual(['claude-code', 'codex']);
    expect(listing(home)).toEqual(before);
  });

  it('上级目录恰为主目录时改查视图目录自身', () => {
    const p = prof('mytool', join(home, 'mytool-skills'));
    expect(isInstalled(p, { home })).toBe(false);
    mkdirSync(join(home, 'mytool-skills'));
    expect(isInstalled(p, { home })).toBe(true);
  });

  it('上级是磁盘根目录时改查视图目录自身', () => {
    const root = parse(home).root;
    const p = prof('rootish', join(root, 'skills-probe-xyz'));
    const seen: string[] = [];
    isInstalled(p, { home, exists: (x) => (seen.push(x), false) });
    expect(seen).toEqual([p.viewDir]);
  });

  it.runIf(process.platform === 'win32')('Windows 上主目录比较不区分大小写', () => {
    const p = prof('mixed', join(home.toUpperCase(), 'mytool-skills'));
    const seen: string[] = [];
    isInstalled(p, { home: home.toLowerCase(), exists: (x) => (seen.push(x), false) });
    expect(seen).toEqual([p.viewDir]);
  });

  it('exists 可注入', () => {
    const p = prof('x', join(home, '.x', 'skills'));
    expect(isInstalled(p, { home, exists: () => true })).toBe(true);
    expect(isInstalled(p, { home, exists: () => false })).toBe(false);
  });

  it('按规范名标当前项，别名对应的 profile 也只有一个当前项', () => {
    const res = listAgents(profiles(), 'claude-code', { home });
    expect(res.map((a) => a.current)).toEqual([false, true, false]);
  });

  it('未知的当前 Agent 追加为末项，且恰有一个当前项', () => {
    const res = listAgents(profiles(), 'foo', { home });
    expect(res).toHaveLength(4);
    expect(res[3]).toMatchObject({ name: 'foo', current: true, installed: false });
    expect(res.filter((a) => a.current)).toHaveLength(1);
  });

  it('单项检测抛错按未检测到', () => {
    const res = listAgents(profiles(), 'workbuddy', {
      home,
      exists: (p) => {
        throw new Error('boom ' + p);
      },
    });
    expect(res.every((a) => a.installed === false)).toBe(true);
    expect(res).toHaveLength(3);
  });
});

describe('readChoice / writeChoice', () => {
  const known = ['workbuddy', 'claude-code', 'codex'];

  it('文件不存在时为 undefined', () => {
    expect(readChoice(join(home, 'nope.json'), known)).toBeUndefined();
  });

  it('损坏、非字符串、不在名单一律视为没有', () => {
    const f = join(home, 'c.json');
    writeFileSync(f, '{bad');
    expect(readChoice(f, known)).toBeUndefined();
    writeFileSync(f, JSON.stringify({ agent: 5 }));
    expect(readChoice(f, known)).toBeUndefined();
    writeFileSync(f, JSON.stringify({ agent: 'ghost' }));
    expect(readChoice(f, known)).toBeUndefined();
    writeFileSync(f, 'null');
    expect(readChoice(f, known)).toBeUndefined();
  });

  it('写后可读回，目录里只有目标文件', () => {
    const dir = join(home, 'ud');
    const f = join(dir, 'agent-choice.json');
    writeChoice(f, 'codex');
    expect(readChoice(f, known)).toBe('codex');
    expect(JSON.parse(readFileSync(f, 'utf8'))).toEqual({ agent: 'codex' });
    expect(readdirSync(dir)).toEqual(['agent-choice.json']);
  });

  it('写失败时抛错且无临时文件残留', () => {
    const dir = join(home, 'ud2');
    mkdirSync(dir);
    // 目标路径是一个目录，rename 会失败
    const f = join(dir, 'agent-choice.json');
    mkdirSync(f);
    writeFileSync(join(f, 'keep'), 'x');
    expect(() => writeChoice(f, 'codex')).toThrow();
    expect(readdirSync(dir)).toEqual(['agent-choice.json']);
  });
});

describe('resolveStartupAgent', () => {
  const builtinOrder = ['workbuddy', 'codebuddy', 'claude-code', 'codex'];
  let choiceFile: string;
  beforeEach(() => {
    choiceFile = join(home, 'ud', 'agent-choice.json');
  });

  const run = (argv: string[], env: Record<string, string | undefined>, ps = profiles()) =>
    resolveStartupAgent({ argv, env, choiceFile, profiles: ps, builtinOrder, deps: { home } });

  it('显式优先于记住的选择与检测', () => {
    mkdirSync(join(home, '.claude'));
    writeChoice(choiceFile, 'codex');
    expect(run(['node', 'x', '--agent', 'trae'], {})).toEqual({ name: 'trae', source: 'explicit' });
  });

  it('其次是记住的选择', () => {
    mkdirSync(join(home, '.claude'));
    writeChoice(choiceFile, 'codex');
    expect(run(['node', 'x'], {})).toEqual({ name: 'codex', source: 'remembered' });
  });

  it('记住的名字无效时回退到检测', () => {
    mkdirSync(join(home, '.claude'));
    writeChoice(choiceFile, 'ghost');
    expect(run(['node', 'x'], {})).toEqual({ name: 'claude-code', source: 'detected' });
  });

  it('检测取内置顺序中第一个已检测到的', () => {
    mkdirSync(join(home, '.codex'));
    mkdirSync(join(home, '.claude'));
    expect(run(['node', 'x'], {})).toEqual({ name: 'claude-code', source: 'detected' });
  });

  it('自定义 Agent 排在内置之后；覆盖内置名时保持内置位置', () => {
    const custom = prof('zeta', join(home, '.zeta', 'skills'));
    mkdirSync(join(home, '.zeta'));
    expect(run(['node', 'x'], {}, [custom, ...profiles()])).toEqual({ name: 'zeta', source: 'detected' });
    mkdirSync(join(home, '.codex'));
    expect(run(['node', 'x'], {}, [custom, ...profiles()])).toEqual({ name: 'codex', source: 'detected' });
    // 用户覆盖 codex（排在 profiles 最前）仍排在 workbuddy、claude-code 之后
    mkdirSync(join(home, '.claude'));
    const overCodex = prof('codex', join(home, '.codex', 'skills'));
    expect(run(['node', 'x'], {}, [overCodex, ...profiles().filter((p) => p.name !== 'codex')])).toEqual({
      name: 'claude-code',
      source: 'detected',
    });
  });

  it('什么都没有时回退到默认 workbuddy', () => {
    expect(run(['node', 'x'], {})).toEqual({ name: 'workbuddy', source: 'default' });
  });

  it('应用自己写下的环境变量不算显式（自锁防护）', () => {
    writeChoice(choiceFile, 'codex');
    expect(run(['node', 'x'], { SKILLS_AGENT: 'claude-code', SKILLS_AGENT_BY_APP: 'claude-code' })).toEqual({
      name: 'codex',
      source: 'remembered',
    });
  });
});

describe('启动解析单例状态', () => {
  it('未设置时为 undefined，设置后可读', () => {
    expect(getStartupResolution()).toBeUndefined();
    expect(getChoiceFile()).toBeUndefined();
    setStartupResolution({ name: 'codex', source: 'remembered' });
    setChoiceFile('/x/y.json');
    expect(getStartupResolution()).toEqual({ name: 'codex', source: 'remembered' });
    expect(getChoiceFile()).toBe('/x/y.json');
    setStartupResolution(undefined);
    setChoiceFile(undefined);
    expect(getStartupResolution()).toBeUndefined();
    expect(existsSync('/x/y.json')).toBe(false);
  });
});

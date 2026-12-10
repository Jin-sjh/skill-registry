// C0 特征测试：冻结“已检测到”规则在若干主目录布局下的结果（agent-adapter-sdk 任务 1.5）。
// 期望值写死而不是与自身比较；C1 把 `detect` 换成新实现后，同一张表必须仍然成立。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let home: string;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'detect-eq-'));
  for (const k of ['USERPROFILE', 'HOME']) saved[k] = process.env[k];
  process.env.USERPROFILE = home;
  process.env.HOME = home;
  vi.resetModules();
});
afterEach(() => {
  for (const k of Object.keys(saved)) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(home, { recursive: true, force: true });
  vi.resetModules();
});

async function detect(dirs: string[], customToml = ''): Promise<Record<string, boolean>> {
  for (const d of dirs) mkdirSync(join(home, d), { recursive: true });
  if (customToml) {
    mkdirSync(join(home, '.config', 'skills'), { recursive: true });
    writeFileSync(join(home, '.config', 'skills', 'agents.toml'), customToml);
    vi.resetModules();
  }
  const { knownProfiles } = await import('../src/agents/resolve.js');
  const { listAgents } = await import('../src/service/agents.js');
  const entries = listAgents(knownProfiles(home), 'workbuddy', { home });
  return Object.fromEntries(entries.map((e) => [e.name, e.installed]));
}

const NONE = { workbuddy: false, codebuddy: false, 'claude-code': false, codex: false, gemini: false, copilot: false, trae: false };

describe('已检测到规则', () => {
  it('空主目录：全部未检测到', async () => {
    expect(await detect([])).toEqual(NONE);
  });

  it('.claude 与 .codex', async () => {
    expect(await detect(['.claude', '.codex'])).toEqual({ ...NONE, 'claude-code': true, codex: true });
  });

  it('各内置 Agent 的目录各自只点亮自己（copilot=.agents，trae=.traecli）', async () => {
    expect(await detect(['.workbuddy', '.codebuddy', '.gemini', '.agents', '.traecli'])).toEqual({
      ...NONE,
      workbuddy: true,
      codebuddy: true,
      gemini: true,
      copilot: true,
      trae: true,
    });
  });

  it('视图目录自身存在而上级不存在不可能；仅 .config 存在不算', async () => {
    expect(await detect(['.config/skills'])).toEqual(NONE);
  });

  it('视图目录直接位于主目录下的自定义 Agent：以视图目录自身为准', async () => {
    const toml = `[[agents]]\nname = "flat"\nview_dir = ${JSON.stringify(join(home, 'flat-skills'))}\n`;
    const without = await detect([], toml);
    expect(without.flat).toBe(false);
    rmSync(join(home, '.config'), { recursive: true, force: true });
    const withDir = await detect(['flat-skills'], toml);
    expect(withDir.flat).toBe(true);
  });

  it('自定义 Agent 的视图目录上级存在即检测到', async () => {
    const toml = `[[agents]]\nname = "deep"\nview_dir = ${JSON.stringify(join(home, '.deep', 'skills'))}\n`;
    expect((await detect(['.deep'], toml)).deep).toBe(true);
  });

  it('同名覆盖内置：codex 改了视图目录后按新目录判断', async () => {
    const toml = `[[agents]]\nname = "codex"\nview_dir = ${JSON.stringify(join(home, '.codex2', 'skills'))}\n`;
    const r = await detect(['.codex'], toml);
    expect(r.codex).toBe(false);
  });
});

// ---- C1：新实现必须与旧规则（service/agents.isInstalled）逐 Agent 等价 ----
describe('新检测与旧规则等价（C1）', () => {
  const LAYOUTS: string[][] = [[], ['.claude', '.codex'], ['.workbuddy', '.codebuddy', '.gemini', '.agents', '.traecli'], ['.config/skills'], ['.deep']];
  const toml = (h: string) =>
    `[[agents]]\nname = "flat"\nview_dir = ${JSON.stringify(join(h, 'flat-skills'))}\n\n[[agents]]\nname = "deep"\nview_dir = ${JSON.stringify(join(h, '.deep', 'skills'))}\n\n[[agents]]\nname = "codex"\nview_dir = ${JSON.stringify(join(h, '.codex2', 'skills'))}\n`;

  it.each(LAYOUTS.map((l) => [l.join(',') || '(空)', l] as const))('布局 %s：每个内置与自定义 Agent 的结果相同', async (_label, dirs) => {
    for (const d of dirs) mkdirSync(join(home, d), { recursive: true });
    mkdirSync(join(home, 'flat-skills'), { recursive: true });
    rmSync(join(home, 'flat-skills'), { recursive: true });
    mkdirSync(join(home, '.config', 'skills'), { recursive: true });
    writeFileSync(join(home, '.config', 'skills', 'agents.toml'), toml(home));
    vi.resetModules();
    const { allAdapters, toLegacyProfile } = await import('../src/adapters/load.js');
    const { isDetected } = await import('../src/adapters/detect.js');
    const { isInstalled } = await import('../src/agents/resolve.js');
    const adapters = allAdapters(home);
    expect(adapters.map((a) => a.name)).toEqual(expect.arrayContaining(['flat', 'deep', 'codex', 'claude-code']));
    for (const a of adapters) {
      const oldRule = isInstalled(toLegacyProfile(a, home), { home });
      expect(isDetected(a, { home }), `${a.name}`).toBe(oldRule);
    }
  });

  it('内置描述显式写的 detect.dirs 与旧规则推导出的目标逐 Agent 一致', async () => {
    const { BUILTIN_ADAPTERS } = await import('../src/adapters/builtin/index.js');
    const { detectionTarget } = await import('../src/adapters/detect.js');
    const { expandHome } = await import('../src/adapters/load.js');
    for (const a of BUILTIN_ADAPTERS) {
      const derived = detectionTarget(expandHome(a.skills.user, home), home);
      expect(a.detect.dirs!.map((d) => expandHome(d, home)), a.name).toEqual([derived]);
    }
  });

  it('可执行文件只作附带证据：PATH 里有 claude 而没有 .claude 时仍未检测到', async () => {
    const bin = join(home, 'bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'claude.exe'), '');
    const { BUILTIN_ADAPTERS } = await import('../src/adapters/builtin/index.js');
    const { detectAdapters, findExecutable } = await import('../src/adapters/detect.js');
    const env = { PATH: bin, PATHEXT: '.EXE;.CMD' };
    const res = detectAdapters(BUILTIN_ADAPTERS, { home, env, platform: 'win32' });
    const cc = res.find((r) => r.name === 'claude-code')!;
    expect(cc.installed).toBe(false);
    expect(cc.executable?.found).toBe(true);
    expect(res.find((r) => r.name === 'codex')!.executable).toEqual({ found: false });
    // 没有可执行文件声明的 Agent 不带该字段
    expect(res.find((r) => r.name === 'workbuddy')!.executable).toBeUndefined();
    expect(findExecutable(['claude'], { PATH: bin }, 'linux')).toBeUndefined(); // linux 上没有无后缀的 claude
  });
});

describe('resolveDefaultAgent', () => {
  it('只有 .claude 时为 claude-code，来源已检测到；命令行没有记住的选择这一级', async () => {
    mkdirSync(join(home, '.claude'), { recursive: true });
    const { resolveDefaultAgent } = await import('../src/agents/resolve.js');
    expect(resolveDefaultAgent({ argv: ['node', 'x'], env: {}, home })).toEqual({ name: 'claude-code', source: 'detected' });
  });

  it('已有 .workbuddy 与 .claude 时仍是 workbuddy（用过默认行为的机器不受影响）', async () => {
    mkdirSync(join(home, '.workbuddy'), { recursive: true });
    mkdirSync(join(home, '.claude'), { recursive: true });
    const { resolveDefaultAgent } = await import('../src/agents/resolve.js');
    expect(resolveDefaultAgent({ argv: ['node', 'x'], env: {}, home }).name).toBe('workbuddy');
  });

  it('显式指定优先；SKILLS_AGENT_BY_APP 标记的值不算显式；什么都没有时兜底 workbuddy', async () => {
    mkdirSync(join(home, '.claude'), { recursive: true });
    const { resolveDefaultAgent } = await import('../src/agents/resolve.js');
    expect(resolveDefaultAgent({ argv: ['node', 'x', '--agent', 'codex'], env: {}, home })).toEqual({ name: 'codex', source: 'explicit' });
    expect(resolveDefaultAgent({ argv: ['node', 'x'], env: { SKILLS_AGENT: 'codex', SKILLS_AGENT_BY_APP: 'codex' }, home }).source).toBe('detected');
    rmSync(join(home, '.claude'), { recursive: true });
    expect(resolveDefaultAgent({ argv: ['node', 'x'], env: {}, home })).toEqual({ name: 'workbuddy', source: 'default' });
  });

  it('包含 agents.toml 中的自定义 Agent（排在内置之后）', async () => {
    mkdirSync(join(home, '.config', 'skills'), { recursive: true });
    mkdirSync(join(home, '.deep'), { recursive: true });
    writeFileSync(join(home, '.config', 'skills', 'agents.toml'), `[[agents]]\nname = "deep"\nview_dir = ${JSON.stringify(join(home, '.deep', 'skills'))}\n`);
    const { resolveDefaultAgent } = await import('../src/agents/resolve.js');
    expect(resolveDefaultAgent({ argv: ['node', 'x'], env: {}, home })).toEqual({ name: 'deep', source: 'detected' });
  });
});

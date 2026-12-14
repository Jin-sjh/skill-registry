// desktop-ui-v2 任务 3.1：场景页的 IPC（列表、增删改名、模型、MCP、技能、抓取、导出导入、固定）。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cli } from './_cli.js';
import { sandboxEnv, writeSkill } from './fixtures/scene-legacy/build.js';

type Res = { ok: boolean; data?: any; error?: string };
type D = (m: string, p?: Record<string, any>) => Promise<Res>;
let home: string;
let proj: string;
const saved: Record<string, string | undefined> = {};
const KEYS = ['USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR', 'SKILLS_AGENT'];

function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(dir, p).replace(/\\/g, '/')] = readFileSync(p, 'base64');
    }
  };
  walk(dir);
  return out;
}

async function setup(): Promise<D> {
  mkdirSync(join(home, '.claude'), { recursive: true });
  mkdirSync(join(proj, '.git'), { recursive: true });
  writeSkill(join(home, '.skills-registry', 'demo-alpha', '1.0.0'), 'demo-alpha', '1.0.0');
  expect(cli(['init', '--apply'], { home, cwd: proj, env: sandboxEnv(home, 'claude-code') }).code).toBe(0);
  for (const [k, v] of Object.entries(sandboxEnv(home))) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  vi.resetModules();
  return (await import('../src/electron/api.js')).dispatch as D;
}

beforeEach(() => {
  for (const k of KEYS) saved[k] = process.env[k];
  home = mkdtempSync(join(tmpdir(), 'api-sc-'));
  proj = join(home, 'proj');
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(home, { recursive: true, force: true });
  vi.resetModules();
});

describe('scene.*', () => {
  it('增删改名：重名与不合法名称被拒绝且不写文件；general 不能删除', async () => {
    const d = await setup();
    expect((await d('scene.add', { name: 'work' })).ok).toBe(true);
    const before = tree(home);
    for (const name of ['work', 'a/b', 'x\\y', '']) {
      const r = await d('scene.add', { name });
      expect(r.ok, name).toBe(false);
    }
    expect((await d('scene.remove', { name: 'general' })).error).toContain('general');
    expect((await d('scene.rename', { from: 'work', to: 'general' })).ok).toBe(false);
    expect(tree(home)).toEqual(before);
    expect((await d('scene.rename', { from: 'work', to: 'work2' })).ok).toBe(true);
    expect((await d('scene.remove', { name: 'work2' })).ok).toBe(true);
    expect((await d('scene.list')).data.scenes.map((s: any) => s.name)).toEqual(['general']);
  });

  it('按面编辑：技能、MCP、档位；show 返回共享内容与保留面', async () => {
    const d = await setup();
    await d('scene.add', { name: 'work' });
    expect((await d('scene.addSkill', { scene: 'work', skill: 'demo-alpha' })).ok).toBe(true);
    expect((await d('scene.addMcp', { name: 'work', mcp: 'nope' })).ok).toBe(false); // 未注册的 MCP
    expect((await d('mcp.add', { def: { name: 'srv', type: 'stdio', command: 'echo', args: ['hi'] } })).ok).toBe(true);
    expect((await d('scene.addMcp', { name: 'work', mcp: 'srv' })).ok).toBe(true);
    expect((await d('scene.setModel', { name: 'work', tier: 'bogus' })).ok).toBe(false);
    expect((await d('scene.setModel', { name: 'work', tier: 'pro' })).ok).toBe(true);
    const s = (await d('scene.show', { name: 'work' })).data;
    expect(s.shared.skills).toEqual(['demo-alpha']);
    expect(s.shared.mcp).toEqual(['srv']);
    expect(s.shared.model?.tier).toBe('pro');
    expect((await d('scene.removeMcp', { name: 'work', mcp: 'srv' })).ok).toBe(true);
    expect((await d('scene.removeSkill', { scene: 'work', skill: 'demo-alpha' })).ok).toBe(true);
    expect((await d('scene.show', { name: 'nope' })).ok).toBe(false);
  });

  it('抓取：默认预览不写文件；确认后生成场景；需要选档位时作为数据返回', async () => {
    const d = await setup();
    const before = tree(home);
    const prev = await d('scene.capture', { name: 'cur', fromAgent: 'claude-code' });
    expect(prev.ok).toBe(true);
    expect(prev.data.applied ?? false).toBe(false);
    expect(tree(home)).toEqual(before);
    const done = await d('scene.capture', { name: 'cur', fromAgent: 'claude-code', apply: true });
    expect(done.ok).toBe(true);
    expect((await d('scene.list')).data.scenes.map((s: any) => s.name)).toContain('cur');
    expect((await d('scene.capture', { name: 'cur', fromAgent: 'claude-code', apply: true })).ok).toBe(false); // 重名
  });

  it('导出遮盖密钥并列出遮盖项；导入先预览、缺失技能给提示、确认后创建', async () => {
    const d = await setup();
    await d('scene.add', { name: 'work' });
    await d('scene.addSkill', { scene: 'work', skill: 'demo-alpha' });
    await d('mcp.add', { def: { name: 'srv', type: 'stdio', command: 'echo', args: ['--api-key=SECRET123'] } });
    await d('scene.addMcp', { name: 'work', mcp: 'srv' });
    const ex = await d('scene.export', { name: 'work' });
    expect(ex.ok).toBe(true);
    expect(ex.data.text).not.toContain('SECRET123');
    expect(ex.data.redacted.length).toBeGreaterThan(0);

    // 在另一个沙箱里导入：注册表里没有 demo-alpha
    rmSync(join(home, '.skills-registry', 'demo-alpha'), { recursive: true, force: true });
    const before = tree(home);
    const prev = await d('scene.import', { text: ex.data.text, as: 'copy' });
    expect(prev.ok).toBe(true);
    expect(prev.data.applied).toBe(false);
    expect(prev.data.missing.map((m: any) => m.name)).toContain('demo-alpha');
    expect(tree(home)).toEqual(before);
    expect(prev.data.refill).toEqual([]); // 本机已有同名同内容的定义：复用，不需要补密钥
    expect((await d('scene.import', { text: '不是场景文件' })).ok).toBe(false);
    // 本机没有这个 MCP 时：导入后密钥处要补填，预览里列出
    expect((await d('scene.remove', { name: 'work' })).ok).toBe(true);
    expect((await d('mcp.remove', { name: 'srv' })).ok).toBe(true);
    const fresh = await d('scene.import', { text: ex.data.text, as: 'fresh' });
    expect(fresh.data.refill.map((r: any) => r.mcp)).toEqual(['srv']);
    expect(JSON.stringify(fresh.data.refill)).toContain('--api-key');
    const done = await d('scene.import', { text: ex.data.text, as: 'copy', apply: true });
    expect(done.ok).toBe(true);
    expect((await d('scene.list')).data.scenes.map((s: any) => s.name)).toContain('copy');
  });

  it('固定与取消固定：预览不写文件；固定后项目视图用固定场景，不随全局变', async () => {
    const d = await setup();
    await d('scene.add', { name: 'work' });
    await d('scene.addSkill', { scene: 'work', skill: 'demo-alpha' });
    expect((await d('projects.add', { path: proj })).ok).toBe(true);
    const before = tree(home);
    const prev = await d('workbench.use', { scene: 'work', scope: 'project', dryRun: true, projectRoot: proj });
    expect(prev.ok).toBe(true);
    expect(tree(home)).toEqual(before);
    expect((await d('workbench.use', { scene: 'work', scope: 'project', dryRun: false, projectRoot: proj })).ok).toBe(true);
    const projSkill = join(proj, '.claude', 'skills', 'demo-alpha');
    expect(existsSync(projSkill)).toBe(true);
    // 全局切到别的场景，项目视图不变
    expect((await d('workbench.use', { scene: 'general', dryRun: false })).ok).toBe(true);
    expect(existsSync(projSkill)).toBe(true);
    const un = await d('workbench.use', { unpin: true, scope: 'project', dryRun: false, projectRoot: proj });
    expect(un.ok).toBe(true);
    expect((await d('projects.list', { projectRoot: proj })).data.projects.find((x: any) => x.path === proj || x.root === proj)?.pinned ?? null).toBeNull();
  });
});

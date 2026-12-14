// desktop-ui-v2 任务 2.1：工作台的 IPC（workbench.state、workbench.use 的预览与执行、迁移提示、首次引导）。
// 每个用例用独立的沙箱主目录，模块按用例重新加载（api.ts 缓存 client，所以环境变量变化后需重载）。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildFixture, sandboxEnv, writeSkill } from './fixtures/scene-legacy/build.js';
import { cli } from './_cli.js';

type Res = { ok: boolean; data?: any; error?: string };
let home: string;
const saved: Record<string, string | undefined> = {};
const KEYS = ['USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR', 'SKILLS_AGENT', 'SKILLS_NO_MIGRATE'];

function useSandbox(dir: string): void {
  for (const [k, v] of Object.entries(sandboxEnv(dir))) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

async function load(): Promise<(m: string, p?: Record<string, any>) => Promise<Res>> {
  vi.resetModules();
  const api = await import('../src/electron/api.js');
  return api.dispatch as (m: string, p?: Record<string, any>) => Promise<Res>;
}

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

beforeEach(() => {
  for (const k of KEYS) saved[k] = process.env[k];
  home = mkdtempSync(join(tmpdir(), 'api-wb-'));
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(home, { recursive: true, force: true });
  vi.resetModules();
});

describe('workbench.state', () => {
  it('旧配置未迁移：带迁移提示，migrated 为假，不写任何文件', async () => {
    buildFixture('multi-diff', home);
    useSandbox(home);
    const dispatch = await load();
    const before = tree(home);
    const r = await dispatch('workbench.state');
    expect(r.ok).toBe(true);
    expect(r.data.migrated).toBe(false);
    expect(typeof r.data.migration).toBe('string');
    expect(tree(home)).toEqual(before);
  });

  it('迁移后：没有迁移提示；每个已知 Agent 一行，检测到的有链接状态', async () => {
    buildFixture('multi-diff', home);
    expect(cli(['migrate', '--apply'], { home, cwd: home, env: sandboxEnv(home, 'workbuddy') }).code).toBe(0);
    useSandbox(home);
    const dispatch = await load();
    const r = await dispatch('workbench.state');
    expect(r.data.migrated).toBe(true);
    expect(r.data.migration).toBeUndefined();
    const rows = r.data.agents as any[];
    const detected = rows.filter((a) => a.detected);
    expect(detected.length).toBeGreaterThanOrEqual(2);
    for (const a of detected) expect(a.links).toBeDefined();
    for (const a of rows.filter((x) => !x.detected)) expect(a.links).toBeUndefined();
    // 三个配置面里只有技能、MCP、模型，不出现未交付的面
    expect(Object.keys(rows[0].facets).sort()).toEqual(['mcp', 'model', 'skills']);
  });
});

describe('workbench.use：预览与执行', () => {
  async function migrated() {
    buildFixture('multi-diff', home);
    expect(cli(['migrate', '--apply'], { home, cwd: home, env: sandboxEnv(home, 'workbuddy') }).code).toBe(0);
    useSandbox(home);
    return load();
  }

  it('dryRun 不写文件；逐 Agent 返回；执行后各 Agent 的实际结果与预览同一套结构', async () => {
    const dispatch = await migrated();
    const scenes = (await dispatch('scene.list')).data;
    const target = (scenes.scenes as any[]).map((s) => s.name).find((n) => n !== scenes.active) ?? 'general';
    const before = tree(home);
    const preview = await dispatch('workbench.use', { scene: target, dryRun: true });
    expect(preview.ok).toBe(true);
    expect(preview.data.dryRun).toBe(true);
    expect(preview.data.agents.length).toBeGreaterThanOrEqual(2);
    expect(tree(home)).toEqual(before);

    const done = await dispatch('workbench.use', { scene: target, dryRun: false });
    expect(done.ok).toBe(true);
    expect(done.data.agents.map((a: any) => [a.agent, a.status])).toEqual(preview.data.agents.map((a: any) => [a.agent, a.status]));
    expect(tree(home)).not.toEqual(before);
  });

  it('dryRun 不创建尚不存在的视图目录（--dry-run 零副作用）', async () => {
    mkdirSync(join(home, '.claude'), { recursive: true });
    mkdirSync(join(home, '.codex'), { recursive: true });
    writeSkill(join(home, '.skills-registry', 'demo-alpha', '1.0.0'), 'demo-alpha', '1.0.0');
    const env = sandboxEnv(home, 'claude-code');
    for (const args of [['init', '--apply'], ['scene', 'add', 'work'], ['add', 'demo-alpha', '--scene', 'work']]) {
      expect(cli(args, { home, cwd: home, env }).code).toBe(0);
    }
    useSandbox(home);
    const dispatch = await load();
    expect(existsSync(join(home, '.codex', 'skills'))).toBe(false);
    const r = await dispatch('workbench.use', { scene: 'work', dryRun: true });
    expect(r.ok).toBe(true);
    expect(existsSync(join(home, '.codex', 'skills'))).toBe(false);
  });

  it('场景不存在：被拒绝，不写文件', async () => {
    const dispatch = await migrated();
    const before = tree(home);
    const r = await dispatch('workbench.use', { scene: 'no-such-scene', dryRun: false });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('场景不存在');
    expect(tree(home)).toEqual(before);
  });
});

describe('迁移提示与首次引导', () => {
  it('migrate.run 默认预览，不写文件；apply 后迁移完成并报告', async () => {
    buildFixture('multi-diff', home);
    useSandbox(home);
    const dispatch = await load();
    const before = tree(home);
    const preview = await dispatch('migrate.run', {});
    expect(preview.ok).toBe(true);
    expect(preview.data.status).toBe('preview');
    expect(tree(home)).toEqual(before);
    const applied = await dispatch('migrate.run', { apply: true });
    expect(applied.data.status).toBe('migrated');
    expect((await dispatch('workbench.state')).data.migration).toBeUndefined();
  });

  it('没有任何配置：workbench.state 标明未初始化；workbench.init 创建配置与 general，并报告检测到的 Agent', async () => {
    mkdirSync(join(home, '.claude'), { recursive: true });
    useSandbox(home);
    const dispatch = await load();
    const s = await dispatch('workbench.state');
    expect(s.ok).toBe(true);
    expect(s.data.configured).toBe(false);
    const r = await dispatch('workbench.init');
    expect(r.ok).toBe(true);
    expect(r.data.created).toBe(true);
    expect(r.data.agents).toContain('claude-code');
    expect((await dispatch('workbench.state')).data.configured).toBe(true);
  });

  it('导入已有技能：library.import 默认预览，列出清单且不写注册表', async () => {
    mkdirSync(join(home, '.claude'), { recursive: true });
    writeSkill(join(home, '.claude', 'skills', 'my-skill'), 'my-skill', '1.0.0');
    useSandbox(home);
    const dispatch = await load();
    await dispatch('workbench.init');
    const before = tree(home);
    const r = await dispatch('library.import', { apply: false, agent: 'claude-code' });
    expect(r.ok).toBe(true);
    expect(r.data.plans.map((p: any) => p.name)).toContain('my-skill');
    expect(tree(home)).toEqual(before);
  });
});

// scene-model 任务 6.1：scene capture（design D9，规格 scene-management“抓取 Agent 当前状态为场景”）。
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildContext } from '../src/sdk/context.js';
import { readAgentConfig } from '../src/scenes/agent-config.js';
import { updateWorkbench } from '../src/scenes/store.js';
import { readWorkbench, workbenchPath } from '../src/scenes/workbench.js';
import { cli } from './_cli.js';
import { buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function setup(model = 'opus') {
  const home = mkdtempSync(join(tmpdir(), 'cap-'));
  dirs.push(home);
  buildFixture('multi-diff', home);
  const run = (agent: string, ...args: string[]) => cli(args, { home, cwd: home, env: sandboxEnv(home, agent) });
  expect(run('claude-code', 'migrate', '--apply').code).toBe(0);
  const ctx = (agent: string) => buildContext({ agent, home, env: sandboxEnv(home) });
  const cc = ctx('claude-code');
  const put = (f: string, s: string) => {
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, s);
  };
  put(cc.profile.modelConfig!.filePath!, JSON.stringify({ model, theme: 'dark' }));
  put(
    cc.profile.mcpConfigPaths!.user,
    JSON.stringify({ mcpServers: { search: { type: 'stdio', command: 'npx', args: ['-y', 'mcp-search'], env: { K: 'v' } }, docs: { url: 'https://d.example/mcp', headers: { A: 'b' } } } }),
  );
  // 视图锁里记一个注册表中没有的技能
  appendFileSync(cc.paths.lockFile, '\n[[skills]]\nname = "ghost"\nversion = "9.9.9"\nhash = "x"\nscene = "work"\n');
  const tree = (): Record<string, string> => {
    const out: Record<string, string> = {};
    const walk = (d: string): void => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else out[relative(home, p)] = readFileSync(p, 'base64');
      }
    };
    walk(home);
    return out;
  };
  const json = (agent: string, ...args: string[]) => JSON.parse(run(agent, ...args, '--json').out).data;
  return { home, run, json, ctx, cc, put, tree, wb: () => readWorkbench(workbenchPath(home))! };
}

describe('scene capture', () => {
  it('默认预览：列出将创建的内容，零写入', () => {
    const t = setup();
    const before = t.tree();
    const r = t.json('claude-code', 'scene', 'capture', 'cur', '--from-agent', 'claude-code');
    expect(r.status).toBe('ok');
    expect(r.applied).toBe(false);
    expect(r.skills).toEqual(['demo-alpha@1.0.0']);
    expect(r.unregistered).toEqual([{ name: 'ghost', version: '9.9.9' }]);
    expect(r.model).toEqual({ tier: 'pro', current: 'opus' });
    expect(t.tree()).toEqual(before);
    const text = t.run('claude-code', 'scene', 'capture', 'cur', '--from-agent', 'claude-code').out;
    expect(text).toContain('ghost');
    expect(text).toContain('skills import');
    expect(text).toContain('--apply');
  });

  it('--apply 创建场景：技能、MCP 收入定义库、模型反推为档位', () => {
    const t = setup();
    const r = t.json('claude-code', 'scene', 'capture', 'cur', '--from-agent', 'claude-code', '--apply');
    expect(r.applied).toBe(true);
    const wb = t.wb();
    expect(wb.scenes.cur.skills).toEqual(['demo-alpha@1.0.0']);
    expect([...wb.scenes.cur.mcp].sort()).toEqual(['docs', 'search']);
    expect(wb.scenes.cur.model).toEqual({ tier: 'pro' });
    expect(wb.mcp.search).toMatchObject({ type: 'stdio', command: 'npx', args: ['-y', 'mcp-search'], env: { K: 'v' } });
    expect(wb.mcp.docs).toMatchObject({ type: 'remote', url: 'https://d.example/mcp', headers: { A: 'b' } });
  });

  it('库里已有同名不同内容：改库名、保留 server_name；同名同内容复用', () => {
    const t = setup();
    updateWorkbench(workbenchPath(t.home), (w) => {
      w.mcp.search = { name: 'search', type: 'stdio', command: 'uvx' };
      w.mcp.docs = { name: 'docs', type: 'remote', url: 'https://d.example/mcp', headers: { A: 'b' } };
    });
    const r = t.json('claude-code', 'scene', 'capture', 'cur', '--from-agent', 'claude-code', '--apply');
    const wb = t.wb();
    expect(wb.mcp['search@claude-code']).toMatchObject({ server_name: 'search', command: 'npx' });
    expect(wb.mcp.search.command).toBe('uvx');
    expect([...wb.scenes.cur.mcp].sort()).toEqual(['docs', 'search@claude-code']);
    expect(r.mcp).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'search@claude-code', action: 'renamed' }), expect.objectContaining({ name: 'docs', action: 'reused' })]));
  });

  it('回到同一 Agent 投影时不接管手写条目', () => {
    const t = setup();
    t.run('claude-code', 'scene', 'capture', 'cur', '--from-agent', 'claude-code', '--apply');
    const file = t.cc.profile.mcpConfigPaths!.user;
    const before = readFileSync(file, 'utf8');
    t.run('claude-code', 'use', 'cur');
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(JSON.parse(before));
    // 切到没有 MCP 的场景，手写条目也不被删除
    t.run('claude-code', 'use', 'general');
    expect(Object.keys(JSON.parse(readFileSync(file, 'utf8')).mcpServers).sort()).toEqual(['docs', 'search']);
  });

  it('反推不出档位：needs-model-choice，不创建', () => {
    const t = setup('my-custom-model');
    const r = t.json('claude-code', 'scene', 'capture', 'cur', '--from-agent', 'claude-code', '--apply');
    expect(r.status).toBe('needs-model-choice');
    expect(r.model).toBe('my-custom-model');
    expect(t.wb().scenes.cur).toBeUndefined();
    const text = t.run('claude-code', 'scene', 'capture', 'cur', '--from-agent', 'claude-code', '--apply');
    expect(text.err).toContain('--model-tier');
    expect(text.err).toContain('--keep-model');
  });

  it('--model-tier：写成共享档位', () => {
    const t = setup('my-custom-model');
    t.run('claude-code', 'scene', 'capture', 'cur', '--from-agent', 'claude-code', '--model-tier', 'max', '--apply');
    expect(t.wb().scenes.cur.model).toEqual({ tier: 'max' });
  });

  it('--keep-model：写成该 Agent 的覆盖 model.name，共享定义无模型', () => {
    const t = setup('my-custom-model');
    t.run('codex', 'scene', 'capture', 'cur', '--from-agent', 'claude-code', '--keep-model', '--apply');
    expect(t.wb().scenes.cur.model).toBeUndefined();
    const f = readAgentConfig(t.cc.paths.configFile);
    if (f.kind !== 'v2') throw new Error('未迁移');
    expect(f.config.overrides.cur.model).toEqual({ name: 'my-custom-model' });
  });

  // scene-model 任务 7.8：未迁移时自动迁移；这里验证应急开关 SKILLS_NO_MIGRATE=1 时返回 migration-required
  it('校验：同名场景已存在、档位不合法、未迁移且停用迁移', () => {
    const t = setup();
    expect(t.json('claude-code', 'scene', 'capture', 'work', '--from-agent', 'claude-code').status).toBe('scene-exists');
    expect(t.json('claude-code', 'scene', 'capture', 'cur', '--from-agent', 'claude-code', '--model-tier', 'huge').status).toBe('invalid-tier');
    const h2 = mkdtempSync(join(tmpdir(), 'cap-'));
    dirs.push(h2);
    buildFixture('multi-diff', h2);
    const r = cli(['scene', 'capture', 'cur', '--from-agent', 'claude-code', '--apply', '--json'], { home: h2, cwd: h2, env: { ...sandboxEnv(h2, 'claude-code'), SKILLS_NO_MIGRATE: '1' } });
    expect(JSON.parse(r.out).data.status).toBe('migration-required');
  });
});

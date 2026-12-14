// scene-model 任务 5.2：MCP 定义库移入共享存储（design D8“MCP 定义库”）。
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readAgentConfig } from '../src/scenes/agent-config.js';
import { buildContext } from '../src/sdk/context.js';
import { readWorkbench, updateWorkbench, workbenchPath } from '../src/scenes/store.js';
import { cli } from './_cli.js';
import { buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function tree(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(root, p)] = readFileSync(p, 'base64');
    }
  };
  walk(root);
  return out;
}

function setup(migrated = true, extraEnv: Record<string, string> = {}) {
  const home = mkdtempSync(join(tmpdir(), 'ml-'));
  dirs.push(home);
  const fx = buildFixture('multi-diff', home);
  const run = (agent: string | undefined, ...args: string[]) => cli(args, { home, cwd: fx.project, env: { ...sandboxEnv(home, agent), ...extraEnv } });
  if (migrated) expect(run('workbuddy', 'migrate', '--apply').code).toBe(0);
  const wb = () => readWorkbench(workbenchPath(home))!;
  const data = (agent: string, ...args: string[]) => JSON.parse(run(agent, ...args, '--json').out).data;
  return { home, run, wb, data };
}

describe('共享定义库', () => {
  it('一个 Agent 添加的定义，另一个 Agent 列得出来；写在共享场景文件里', () => {
    const { run, wb } = setup();
    expect(run('claude-code', 'mcp', 'add', 'search', '--type', 'stdio', '--command', 'npx', '--args', '-y,mcp-search').out).toContain('已注册 MCP 定义 search');
    expect(wb().mcp.search).toMatchObject({ name: 'search', command: 'npx', args: ['-y', 'mcp-search'] });
    expect(run('codex', 'mcp', 'list').out).toContain('search');
  });

  it('server_name：--server-name 设投影键，列表里显示', () => {
    const { run, wb } = setup();
    run('workbuddy', 'mcp', 'add', 'gh', '--type', 'remote', '--url', 'https://x/mcp', '--server-name', 'github@corp');
    expect(wb().mcp.gh.server_name).toBe('github@corp');
    expect(run('workbuddy', 'mcp', 'list').out).toContain('github@corp');
  });

  it('重名拒绝', () => {
    const { run } = setup();
    run('workbuddy', 'mcp', 'add', 'search', '--command', 'npx');
    expect(run('workbuddy', 'mcp', 'add', 'search', '--command', 'npx').err).toContain('已存在');
  });
});

describe('--env', () => {
  it('可重复，每个按第一个 = 切分，值可含逗号', () => {
    const { run, wb } = setup();
    run('workbuddy', 'mcp', 'add', 'a', '--command', 'x', '--env', 'URL=http://h?a=1,b=2', '--env', 'TOKEN=t=1');
    expect(wb().mcp.a.env).toEqual({ URL: 'http://h?a=1,b=2', TOKEN: 't=1' });
  });

  it('只有一个 --env 时不切分；值里像是多个变量时提示重复 --env', () => {
    const { run, wb } = setup();
    const r = run('workbuddy', 'mcp', 'add', 'a', '--command', 'x', '--env', 'K=V,K2=V2');
    expect(wb().mcp.a.env).toEqual({ K: 'V,K2=V2' });
    expect(r.out + r.err).toContain('请重复 --env');
  });

  // scene-model 任务 7.8：旧路径只在内部旧写入模式下可达
  it('未迁移时（旧路径）同样按新规则解析', () => {
    const { home, run } = setup(false, { SKILLS_LEGACY_WRITES: '1' });
    run('workbuddy', 'mcp', 'add', 'a', '--command', 'x', '--env', 'K=V,K2=V2');
    const f = readAgentConfig(buildContext({ agent: 'workbuddy', home, env: sandboxEnv(home) }).paths.configFile);
    expect(f.kind === 'v1' && f.config.mcp?.a.env).toEqual({ K: 'V,K2=V2' });
  });
});

describe('mcp edit', () => {
  it('只改给出的字段', () => {
    const { run, wb } = setup();
    run('workbuddy', 'mcp', 'add', 'search', '--command', 'npx', '--args', '-y,mcp-search', '--description', 'd');
    expect(run('workbuddy', 'mcp', 'edit', 'search', '--args', '-y,mcp-search@2').out).toContain('已修改 MCP 定义 search');
    expect(wb().mcp.search).toMatchObject({ command: 'npx', args: ['-y', 'mcp-search@2'], description: 'd' });
    run('workbuddy', 'mcp', 'edit', 'search', '--server-name', 'srch');
    expect(wb().mcp.search).toMatchObject({ server_name: 'srch', args: ['-y', 'mcp-search@2'] });
  });

  // scene-model 任务 7.8：未迁移时自动迁移；SKILLS_NO_MIGRATE=1 时返回 migration-required
  it('不存在时报错不写；SKILLS_NO_MIGRATE=1 且未迁移时返回 migration-required', () => {
    const { home, run } = setup();
    const before = tree(home);
    expect(run('workbuddy', 'mcp', 'edit', 'nope', '--command', 'x').err).toContain('不存在');
    expect(tree(home)).toEqual(before);
    const u = setup(false, { SKILLS_NO_MIGRATE: '1' });
    expect(u.data('workbuddy', 'mcp', 'add', 'a', '--command', 'x')).toMatchObject({ status: 'migration-required' });
    expect(u.data('workbuddy', 'mcp', 'edit', 'a', '--command', 'y')).toMatchObject({ status: 'migration-required' });
  });
});

describe('mcp remove', () => {
  it('被场景或覆盖引用时拒绝并列出；--force 删除并移除引用', () => {
    const { home, run, wb } = setup();
    run('workbuddy', 'mcp', 'add', 'search', '--command', 'npx');
    run('workbuddy', 'scene', 'add-mcp', 'work', 'search');
    run('codex', 'scene', 'add-mcp', 'general', 'search', '--override');
    const before = tree(home);
    const r = run('workbuddy', 'mcp', 'remove', 'search');
    expect(r.err).toContain('场景 work');
    expect(r.err).toContain('codex 对场景 general 的覆盖');
    expect(tree(home)).toEqual(before);
    expect(run('workbuddy', 'mcp', 'remove', 'search', '--force').out).toContain('已删除 MCP 定义 search');
    expect(wb().mcp.search).toBeUndefined();
    expect(wb().scenes.work.mcp).toEqual([]);
    const f = readAgentConfig(buildContext({ agent: 'codex', home, env: sandboxEnv(home) }).paths.configFile);
    expect(f.kind === 'v2' && f.config.overrides.general.mcp).toEqual([]);
  });

  it('没有引用时直接删除；不存在时报错', () => {
    const { home, run, wb } = setup();
    updateWorkbench(workbenchPath(home), (w) => void (w.mcp.x = { name: 'x', type: 'stdio', command: 'c' }));
    run('workbuddy', 'mcp', 'remove', 'x');
    expect(wb().mcp.x).toBeUndefined();
    expect(run('workbuddy', 'mcp', 'remove', 'x').err).toContain('不存在');
  });
});

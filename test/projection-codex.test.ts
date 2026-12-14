// scene-model 任务 5.4：Codex 接入投影（design D8“适配描述”、D7 写入字段）。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parse } from 'smol-toml';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILTIN_ADAPTERS } from '../src/adapters/builtin/index.js';
import { readProjectionLock } from '../src/lock.js';
import { buildContext } from '../src/sdk/context.js';
import { updateWorkbench, workbenchPath } from '../src/scenes/store.js';
import { cli } from './_cli.js';
import { buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const USER_TOML = '# 我的配置\napproval_policy = "on-request"\n\n[mcp_servers.mine]\ncommand = "mine"\n';

function setup() {
  const home = mkdtempSync(join(tmpdir(), 'pc-'));
  dirs.push(home);
  const fx = buildFixture('multi-diff', home);
  const run = (cwd: string, ...args: string[]) => cli(args, { home, cwd, env: sandboxEnv(home, 'codex') });
  expect(run(home, 'migrate', '--apply').code).toBe(0);
  updateWorkbench(workbenchPath(home), (w) => {
    w.mcp.search = { name: 'search', type: 'stdio', command: 'npx', args: ['-y', 'mcp-search'] };
    w.scenes.work.mcp = ['search'];
    w.scenes.work.model = { name: 'o3' };
  });
  const ctx = buildContext({ agent: 'codex', home, env: sandboxEnv(home) });
  const file = join(home, '.codex', 'config.toml');
  const put = (f: string, text: string) => {
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, text);
  };
  const backups = (f: string) => readdirSync(dirname(f)).filter((n) => n.startsWith('config.toml.bak.'));
  return { home, project: fx.project, run, ctx, file, put, backups };
}

describe('codex 的 use', () => {
  it('写入 [mcp_servers.<名>] 与顶层 model，一次备份，投影记录一条 mcp+model；用户内容保留', () => {
    const { home, run, ctx, file, put, backups } = setup();
    put(file, USER_TOML);
    const r = run(home, 'use', 'work');
    expect(r.code).toBe(0);
    const text = readFileSync(file, 'utf8');
    expect(text.startsWith('# 我的配置\napproval_policy = "on-request"\nmodel = "o3"\n')).toBe(true);
    expect(parse(text)).toMatchObject({ model: 'o3', mcp_servers: { mine: { command: 'mine' }, search: { command: 'npx', args: ['-y', 'mcp-search'] } } });
    expect(backups(file)).toHaveLength(1);
    const lock = readProjectionLock(ctx.paths.harnessLockFile)!;
    expect(lock.targets).toEqual([expect.objectContaining({ file, mcp: true, modelSide: true, managed: ['search'], model: 'o3' })]);
  });

  it('切到没有 MCP 与模型的场景：移除受管表，model 不动', () => {
    const { home, run, file, put } = setup();
    put(file, USER_TOML);
    run(home, 'use', 'work');
    run(home, 'use', 'general');
    const doc = parse(readFileSync(file, 'utf8')) as any;
    expect(Object.keys(doc.mcp_servers)).toEqual(['mine']);
    expect(doc.model).toBe('o3');
  });

  it('restore 回到投影前', () => {
    const { home, run, file, put } = setup();
    put(file, USER_TOML);
    run(home, 'use', 'work');
    const list = JSON.parse(run(home, 'restore', '--json').out).data.backups as Array<{ id: string; path: string }>;
    const entry = list.find((b) => b.path.includes('config.toml.bak.'))!;
    expect(run(home, 'restore', entry.id, '--apply').code).toBe(0);
    expect(readFileSync(file, 'utf8')).toBe(USER_TOML);
  });

  it('同名手写条目（内联写法）不接管时跳过并告警；--adopt 接管而写法无法安全改写时报错、文件不变', () => {
    const { home, run, file, put } = setup();
    const inline = '[mcp_servers]\nsearch = { command = "mine" }\n';
    put(file, inline);
    expect(run(home, 'use', 'work').out).toContain('--adopt');
    expect((parse(readFileSync(file, 'utf8')) as any).mcp_servers.search).toEqual({ command: 'mine' });
    put(file, inline);
    const r = run(home, 'use', 'work', '--adopt');
    expect(r.err).toContain('标准表');
    expect(readFileSync(file, 'utf8')).toBe(inline);
  });

  it('顶层有 profile 时告警', () => {
    const { home, run, file, put } = setup();
    put(file, 'profile = "fast"\n\n[profiles.fast]\nmodel = "mini"\n');
    expect(run(home, 'use', 'work').out).toContain('profile');
  });

  it('项目范围写 .codex/config.toml 并提示只在受信任项目生效', () => {
    const { home, project, run, file } = setup();
    const r = run(project, 'use', 'work', '--scope', 'project');
    expect(parse(readFileSync(join(project, '.codex', 'config.toml'), 'utf8'))).toMatchObject({ model: 'o3', mcp_servers: { search: {} } });
    expect(existsSync(file)).toBe(false);
    expect(r.out).toContain('受信任');
  });
});

describe('适配描述', () => {
  it('codex 的 MCP 由 TOML 写入，模型形状为 codex-toml，证据完整', () => {
    const a = BUILTIN_ADAPTERS.find((x) => x.name === 'codex')!;
    expect(a.mcp).toMatchObject({ writer: 'toml', format: 'toml', user: '~/.codex/config.toml', project: '.codex/config.toml' });
    expect(a.model).toMatchObject({ kind: 'file', shape: 'codex-toml', user: '~/.codex/config.toml', project: '.codex/config.toml', field: 'model' });
    expect(a.evidence.mcp?.level).toBe('source');
    expect(a.evidence.model?.level).toBe('source');
    expect(a.evidence.model?.source).toBeTruthy();
  });

  it('profile 的 mcpConfigPaths 对 TOML 同样给出', () => {
    const home = mkdtempSync(join(tmpdir(), 'pc-'));
    dirs.push(home);
    const p = buildContext({ agent: 'codex', home, env: sandboxEnv(home) }).profile;
    expect(p.mcpConfigPaths).toEqual({ user: join(home, '.codex', 'config.toml'), project: '.codex/config.toml' });
    expect(p.modelConfig).toMatchObject({ kind: 'file', shape: 'codex-toml' });
  });

  it('旧的 harness 投影不写 TOML 文件', () => {
    const home = mkdtempSync(join(tmpdir(), 'pc-'));
    dirs.push(home);
    mkdirSync(join(home, '.codex'), { recursive: true });
    const file = join(home, '.codex', 'config.toml');
    writeFileSync(file, USER_TOML);
    // scene-model 任务 7.8：旧 harness 投影引擎只在内部旧写入模式下可达；新模型下的 codex 投影见上面的用例
    const run = (...args: string[]) => cli(args, { home, cwd: home, env: { ...sandboxEnv(home, 'codex'), SKILLS_LEGACY_WRITES: '1' } });
    run('mcp', 'add', 'search', '--command', 'npx');
    run('harness', 'add', 'dev');
    run('harness', 'add-mcp', 'dev', '--mcp', 'search');
    run('harness', 'set-model', 'dev', 'o3');
    run('harness', 'use', 'dev');
    expect(readFileSync(file, 'utf8')).toBe(USER_TOML);
  });
});

// 命令行 --json（agent-adapter-sdk 任务 5.3，验收 6）：每个命令带 --json 只输出一份合法 JSON，data 与 SDK 返回值一致；
// 业务失败退出码 0；配置损坏时 ok=false、error.code=CONFIG_PARSE、退出码 1；不带 --json 时异常照旧抛出。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createClient } from '../src/sdk/index.js';
import { cli, cliAsync, makeCwd } from './_cli.js';

let base: string;
let home: string;
let cwd: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'cli-json-'));
  home = join(base, 'home');
  cwd = makeCwd(base);
  for (const [name, version] of [
    ['alpha', '1.0.0'],
    ['beta', '0.1.0'],
  ]) {
    const d = join(home, '.skills-registry', name, version);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'SKILL.md'), `---\nname: ${name}\nversion: ${version}\n---\n# ${name}\n`);
  }
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const AGENT = ['--agent', 'codex'];

function json(args: string[]) {
  const r = cli([...AGENT, '--json', ...args], { home, cwd });
  expect(r.err).toBe(''); // JSON 模式不向 stderr 写任何东西
  return { code: r.code, body: JSON.parse(r.out) };
}

describe('--json：每个命令', () => {
  it('依次运行全部命令，输出合法 JSON，业务失败也是 ok:true + status、退出码 0', () => {
    const commands: string[][] = [
      [],
      ['init'],
      ['init', '--apply'],
      ['init', '--project'],
      ['import'],
      ['import', '--apply'],
      ['import', '--project'],
      ['use', 'work'],
      ['use'],
      ['sync', '--dry-run'],
      ['sync'],
      ['sync', '--restore', join(base, 'nope')],
      ['add', 'alpha'],
      ['add', 'beta', '--project'],
      ['remove', 'beta'],
      ['list'],
      ['why', 'alpha'],
      ['why'],
      ['doctor'],
      ['store', 'prune', '--dry-run'],
      ['store'],
      ['mcp', 'add', 'search', '--command', 'npx', '--args', '-y,s'],
      ['mcp', 'add', 'search', '--command', 'npx'],
      ['mcp', 'add', 'web', '--type', 'remote'],
      ['mcp', 'list'],
      ['mcp'],
      ['harness', 'add', 'dev', '--scene', 'work'],
      ['harness', 'add-mcp', 'dev', '--mcp', 'search'],
      ['harness', 'set-model', 'dev', 'gpt'],
      ['harness', 'set', 'dev', '--scene', 'work'],
      ['harness', 'list'],
      ['harness', 'use', 'dev', '--dry-run'],
      ['harness', 'use', 'dev'],
      ['harness', 'use', 'nope'],
      ['harness', 'restore', 'dev'],
      ['harness', 'remove-mcp', 'dev', '--mcp', 'search'],
      ['harness', 'remove', 'dev'],
      ['harness', 'remove', 'dev'],
      ['harness'],
      ['mcp', 'remove', 'search'],
      ['mcp', 'remove', 'search'],
    ];
    const statuses: Record<string, unknown> = {};
    for (const args of commands) {
      const { code, body } = json(args);
      expect(code, args.join(' ')).toBe(0);
      expect(body.ok, args.join(' ')).toBe(true);
      expect(body.agent).toEqual({ name: 'codex', source: 'explicit' });
      expect(body.command).toBe(args[0] ?? null);
      expect(body).toHaveProperty('data');
      statuses[args.join(' ') || '(help)'] = body.data?.status;
    }
    expect(statuses).toMatchObject({
      '(help)': 'help',
      init: 'ok',
      'init --apply': 'moved', // 只提示改用 import
      'init --project': 'moved',
      'import --project': 'ok', // 当前目录有 .git，项目根就是它
      use: 'usage',
      why: 'usage',
      store: 'usage',
      'mcp add search --command npx': 'duplicate',
      'mcp add web --type remote': 'invalid',
      'harness use nope': 'missing',
      'harness remove dev': 'missing',
      'mcp remove search': 'missing',
    });
  });

  it('异步命令 install：同样只输出一份 JSON，业务失败退出码 0', async () => {
    for (const [args, status] of [
      [['install'], 'usage'],
      [['install', join(base, 'nope')], 'source-error'],
    ] as Array<[string[], string]>) {
      const r = await cliAsync([...AGENT, '--json', ...args], { home, cwd });
      expect(r.err).toBe('');
      expect(r.code).toBe(0);
      const body = JSON.parse(r.out);
      expect(body).toMatchObject({ ok: true, command: 'install', data: { status } });
    }
  });

  it('data 与 SDK 的返回值一致', () => {
    json(['add', 'alpha']);
    const c = createClient({ agent: 'codex', home, projectRoot: cwd, env: {} });
    expect(json(['list', '--effective']).body.data).toEqual(JSON.parse(JSON.stringify(c.scene.effective())));
    expect(json(['list']).body.data).toEqual(JSON.parse(JSON.stringify(c.registry.list({ agent: 'codex' }))));
    expect(json(['why', 'alpha']).body.data).toEqual(JSON.parse(JSON.stringify(c.registry.why('alpha'))));
    expect(json(['store', 'orphans']).body.data).toEqual({ orphans: c.registry.orphans() });
    expect(json(['store', 'prune']).body.data).toEqual({ orphans: c.registry.orphans(), renamedTo: 'store orphans' });
    expect(json(['mcp', 'list']).body.data).toEqual(c.mcp.list());
  });

  it('sync --dry-run：动作列表每项有 code 与 message', () => {
    json(['add', 'alpha']);
    const { body } = json(['sync', '--dry-run', '--prune']);
    expect(body.data.actions.length).toBeGreaterThan(0);
    for (const a of body.data.actions) {
      expect(typeof a.code).toBe('string');
      expect(a.code).not.toBe('other');
      expect(typeof a.message).toBe('string');
    }
    expect(body.data.actions.map((a: { code: string }) => a.code)).toContain('link.dry-run');
  });
});

describe('--json：异常', () => {
  function corrupt() {
    const dir = join(home, '.config', 'skills-codex');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'config.toml'), 'active_scene = [unclosed\n');
  }

  it('配置无法解析：ok=false、error.code=CONFIG_PARSE、退出码 1', () => {
    corrupt();
    const { code, body } = json(['list']);
    expect(code).toBe(1);
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe('CONFIG_PARSE');
    expect(typeof body.error.message).toBe('string');
  });

  it('不带 --json：异常照旧抛出（由 Node 以退出码 1 打印堆栈），不输出 JSON', () => {
    corrupt();
    expect(() => cli([...AGENT, 'list'], { home, cwd })).toThrowError(expect.objectContaining({ code: 'CONFIG_PARSE' }));
  });
});

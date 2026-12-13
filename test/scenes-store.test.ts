// scene-model 任务 2.4：共享场景文件 workbench.toml 的读写与写锁。
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  WORKBENCH_LOCK,
  emptyWorkbench,
  readWorkbench,
  serializeWorkbench,
  updateWorkbench,
  withWorkbenchLock,
  workbenchPath,
  writeWorkbench,
} from '../src/scenes/store.js';
import type { Workbench } from '../src/scenes/store.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const temp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'wb-'));
  dirs.push(d);
  return d;
};

function full(): Workbench {
  const wb = emptyWorkbench();
  wb.migratedFrom = ['workbuddy', 'claude-code'];
  wb.skippedAgents = ['trae'];
  wb.scenes.general = { skills: ['demo-alpha', 'demo-beta@^1'], mcp: ['search'], model: { tier: 'pro' }, extra: {} };
  wb.scenes['写作 "草稿"'] = {
    skills: ['p\\q'],
    mcp: [],
    extra: { instructions: { files: ['AGENTS.md'] }, env: { A: '1' }, unknown_key: 3 },
  };
  wb.mcp = {
    search: { name: 'search', type: 'stdio', command: 'npx', args: ['-y', 'mcp-search'], env: { KEY: 'v"1' } },
    'search@codex': { name: 'search@codex', server_name: 'search', type: 'stdio', command: 'uvx' },
    remote: { name: 'remote', type: 'remote', url: 'https://x/mcp?a=1', headers: { Authorization: 'Bearer t' }, description: 'r' },
  };
  wb.tierPresets = { openai: { pro: 'my-model' }, 'my claude': { lite: 'haiku', max: 'fable' } };
  wb.harnessAliases = { dev: 'dev-harness', 'x.y': 'x.y-harness' };
  wb.projects = [{ path: 'D:/work/app' }, { path: 'C:\\Users\\u\\proj' }];
  return wb;
}

describe('workbench.toml 读写', () => {
  it('路径在 ~/.config/skills 下，与 workbuddy 的 config.toml 同目录', () => {
    expect(workbenchPath('H')).toBe(join('H', '.config', 'skills', 'workbench.toml'));
  });

  it('往返：三面、预留面与未知键、MCP 库与 server_name、档位预设、改名记录、项目登记表', () => {
    const path = join(temp(), 'workbench.toml');
    writeWorkbench(path, full());
    expect(readWorkbench(path)).toEqual(full());
  });

  it('server_name 等于 name 时不写出', () => {
    const wb = emptyWorkbench();
    wb.mcp.s = { name: 's', server_name: 's', type: 'stdio', command: 'x' };
    expect(serializeWorkbench(wb)).not.toContain('server_name');
  });

  it('不存在时返回 undefined；缺少 general 时补上', () => {
    const dir = temp();
    expect(readWorkbench(join(dir, 'none.toml'))).toBeUndefined();
    const path = join(dir, 'workbench.toml');
    writeFileSync(path, 'schema = "1"\n[scenes.work]\nskills = ["a"]\n');
    expect(Object.keys(readWorkbench(path)!.scenes).sort()).toEqual(['general', 'work']);
  });

  it.each([
    ['语法错误', 'schema = "1"\n[scenes\n'],
    ['schema 不对', 'schema = "9"\n'],
    ['缺少 schema', '[scenes.general]\nskills = []\n'],
  ])('%s 时抛 WORKBENCH_PARSE', (_n, text) => {
    const path = join(temp(), 'workbench.toml');
    writeFileSync(path, text);
    expect(() => readWorkbench(path)).toThrow(expect.objectContaining({ code: 'WORKBENCH_PARSE' }));
  });

  it('写入用临时文件加改名，不留临时文件', () => {
    const dir = temp();
    writeWorkbench(join(dir, 'workbench.toml'), full());
    expect(readdirSync(dir)).toEqual(['workbench.toml']);
  });
});

describe('workbench.lock', () => {
  it('锁被占用时等待超时抛 WORKBENCH_LOCKED，文件不变', () => {
    const dir = temp();
    const path = join(dir, 'workbench.toml');
    writeWorkbench(path, emptyWorkbench());
    const before = readFileSync(path, 'utf8');
    writeFileSync(join(dir, WORKBENCH_LOCK), 'held');
    expect(() => updateWorkbench(path, (wb) => void (wb.migratedFrom = ['x']), { waitMs: 200 })).toThrow(
      expect.objectContaining({ code: 'WORKBENCH_LOCKED' }),
    );
    expect(readFileSync(path, 'utf8')).toBe(before);
  });

  it('超过 10 分钟的锁被接管', () => {
    const dir = temp();
    const path = join(dir, 'workbench.toml');
    const lock = join(dir, WORKBENCH_LOCK);
    writeFileSync(lock, 'stale');
    const old = new Date(Date.now() - 11 * 60 * 1000);
    utimesSync(lock, old, old);
    updateWorkbench(path, (wb) => void (wb.migratedFrom = ['x']), { waitMs: 200 });
    expect(readWorkbench(path)!.migratedFrom).toEqual(['x']);
    expect(existsSync(lock)).toBe(false);
  });

  it('持有进程已不存在（本机）：立即接管；进程仍在：照常等待', () => {
    const dir = temp();
    const path = join(dir, 'workbench.toml');
    const lock = join(dir, WORKBENCH_LOCK);
    const dead = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']).stdout.toString();
    writeFileSync(lock, `${hostname()} ${dead}`);
    updateWorkbench(path, (wb) => void (wb.migratedFrom = ['x']), { waitMs: 200 });
    expect(readWorkbench(path)!.migratedFrom).toEqual(['x']);
    writeFileSync(lock, `${hostname()} ${process.ppid}`); // 父进程仍在运行
    expect(() => updateWorkbench(path, (wb) => void (wb.migratedFrom = ['y']), { waitMs: 200 })).toThrow(
      expect.objectContaining({ code: 'WORKBENCH_LOCKED' }),
    );
    writeFileSync(lock, `other-host ${dead}`); // 其他主机的锁无法判断，只按 10 分钟规则
    expect(() => updateWorkbench(path, (wb) => void (wb.migratedFrom = ['y']), { waitMs: 200 })).toThrow(
      expect.objectContaining({ code: 'WORKBENCH_LOCKED' }),
    );
  });

  it('mutate 抛错时释放锁，不写入', () => {
    const dir = temp();
    const path = join(dir, 'workbench.toml');
    expect(() =>
      updateWorkbench(path, () => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(readdirSync(dir)).toEqual([]);
  });

  it('同一进程内嵌套持锁不会死锁', () => {
    const path = join(temp(), 'workbench.toml');
    withWorkbenchLock(path, () => updateWorkbench(path, (wb) => void (wb.migratedFrom = ['nested']), { waitMs: 200 }));
    expect(readWorkbench(path)!.migratedFrom).toEqual(['nested']);
  });

  it('两个进程并发读改写各加 10 个场景，全部保留', async () => {
    const path = join(temp(), 'workbench.toml');
    const worker = join(import.meta.dirname, 'fixtures', 'workbench-worker.ts');
    const run = (prefix: string): Promise<number> =>
      new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ['--import', 'tsx', worker, path, prefix, '10'], { stdio: 'inherit', env: {} });
        child.on('error', reject);
        child.on('exit', (code) => resolve(code ?? -1));
      });
    expect(await Promise.all([run('a'), run('b')])).toEqual([0, 0]);
    const names = Object.keys(readWorkbench(path)!.scenes);
    expect(names).toHaveLength(21); // general + 20
  }, 60000);
});

// registry-foundation C1 任务 2.3：来源索引与写锁（design D2，规格 skill-lifecycle“来源索引的完整性”）。
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SOURCES_FILE,
  SOURCES_LOCK,
  parseSourceRecord,
  readSources,
  serializeSourceRecord,
  updateSources,
} from '../src/registry/sources.js';
import type { SourceRecord } from '../src/registry/sources.js';
import { SdkError } from '../src/sdk/errors.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function temp(): string {
  const d = mkdtempSync(join(tmpdir(), 'sr-sources-'));
  dirs.push(d);
  return d;
}

const rec = (over: Partial<SourceRecord> = {}): SourceRecord => ({
  name: 'demo',
  version: '1.2.0',
  kind: 'github',
  location: 'owner/repo',
  ref: 'main',
  subpath: 'skills/demo',
  hash: `tree:sha256:${'a'.repeat(64)}`,
  installedAt: '2026-12-11T08:00:00.000Z',
  ...over,
});

describe('来源索引读写', () => {
  it('没有文件时是空列表', () => {
    expect(readSources(temp())).toEqual([]);
  });

  it('schema 1 的往返', () => {
    const reg = temp();
    const a = rec();
    const b = rec({ name: 'local-one', kind: 'local', location: 'C:\\skills\\local one', ref: undefined, subpath: '' });
    updateSources(reg, () => [a, b]);
    expect(readSources(reg)).toEqual([a, b]);
    const raw = parse(readFileSync(join(reg, SOURCES_FILE), 'utf8')) as Record<string, any>;
    expect(raw.schema).toBe('1');
    expect(raw.skills[0].installed_at).toBe(a.installedAt);
    expect('ref' in raw.skills[1]).toBe(false);
  });

  it('字符串含引号、反斜杠与换行时正确转义', () => {
    const reg = temp();
    const odd = rec({ kind: 'zip', ref: undefined, location: 'C:\\a "b"\\c\nd.zip' });
    updateSources(reg, () => [odd]);
    expect(readSources(reg)[0].location).toBe(odd.location);
  });

  it('mutate 拿到当前内容，返回值成为新内容', () => {
    const reg = temp();
    updateSources(reg, () => [rec()]);
    updateSources(reg, (cur) => [...cur, rec({ name: 'other' })]);
    expect(readSources(reg).map((r) => r.name)).toEqual(['demo', 'other']);
  });

  it('写入用临时文件加改名，不留临时文件与锁', () => {
    const reg = temp();
    updateSources(reg, () => [rec()]);
    expect(readdirSync(reg)).toEqual([SOURCES_FILE]);
  });

  it('单条记录可单独序列化与解析（备份里的 source.toml）', () => {
    const a = rec();
    expect(parseSourceRecord(serializeSourceRecord(a))).toEqual(a);
  });
});

describe('来源索引损坏', () => {
  const corrupt = (reg: string, text: string): void => writeFileSync(join(reg, SOURCES_FILE), text);
  const codeOf = (fn: () => unknown): string | undefined => {
    try {
      fn();
    } catch (e) {
      return e instanceof SdkError ? e.code : `not-sdk:${String(e)}`;
    }
    return undefined;
  };

  it('无法解析时抛 REGISTRY_INDEX_CORRUPT，不当作没有记录', () => {
    const reg = temp();
    corrupt(reg, 'schema = "1"\n[[skills]\nname = ');
    expect(codeOf(() => readSources(reg))).toBe('REGISTRY_INDEX_CORRUPT');
  });

  it('未知 schema 或缺字段同样报损坏', () => {
    const a = temp();
    corrupt(a, 'schema = "9"\n');
    expect(codeOf(() => readSources(a))).toBe('REGISTRY_INDEX_CORRUPT');
    const b = temp();
    corrupt(b, 'schema = "1"\n\n[[skills]]\nname = "demo"\n');
    expect(codeOf(() => readSources(b))).toBe('REGISTRY_INDEX_CORRUPT');
  });

  it('损坏时 updateSources 不写入，原文件不变，锁被释放', () => {
    const reg = temp();
    const text = 'not toml = = =';
    corrupt(reg, text);
    expect(codeOf(() => updateSources(reg, () => [rec()]))).toBe('REGISTRY_INDEX_CORRUPT');
    expect(readFileSync(join(reg, SOURCES_FILE), 'utf8')).toBe(text);
    expect(existsSync(join(reg, SOURCES_LOCK))).toBe(false);
  });
});

describe('写锁', () => {
  it('锁被占用时等待，超时报错且不写入', () => {
    const reg = temp();
    writeFileSync(join(reg, SOURCES_LOCK), 'held');
    const started = Date.now();
    let code: string | undefined;
    try {
      updateSources(reg, () => [rec()], { waitMs: 300 });
    } catch (e) {
      code = (e as SdkError).code;
    }
    expect(code).toBe('REGISTRY_INDEX_LOCKED');
    expect(Date.now() - started).toBeGreaterThanOrEqual(250);
    expect(existsSync(join(reg, SOURCES_FILE))).toBe(false);
    expect(existsSync(join(reg, SOURCES_LOCK))).toBe(true); // 别人的锁不动
  });

  it('超过 10 分钟的锁视为残留，被接管', () => {
    const reg = temp();
    const lock = join(reg, SOURCES_LOCK);
    writeFileSync(lock, 'stale');
    const old = new Date(Date.now() - 11 * 60 * 1000);
    utimesSync(lock, old, old);
    updateSources(reg, () => [rec()], { waitMs: 300 });
    expect(readSources(reg)).toHaveLength(1);
    expect(existsSync(lock)).toBe(false);
  });

  it('mutate 抛错时释放锁，不写入', () => {
    const reg = temp();
    expect(() =>
      updateSources(reg, () => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(readdirSync(reg)).toEqual([]);
  });

  it('两个进程并发各写 15 条，全部保留', async () => {
    const reg = temp();
    const worker = join(import.meta.dirname, 'fixtures', 'sources-worker.ts');
    const run = (prefix: string): Promise<number> =>
      new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ['--import', 'tsx', worker, reg, prefix, '15'], { stdio: 'inherit', env: {} });
        child.on('error', reject);
        child.on('exit', (code) => resolve(code ?? -1));
      });
    const codes = await Promise.all([run('a'), run('b')]);
    expect(codes).toEqual([0, 0]);
    const names = readSources(reg).map((r) => r.name);
    expect(names).toHaveLength(30);
    expect(new Set(names).size).toBe(30);
  });
});

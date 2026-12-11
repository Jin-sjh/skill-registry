// registry-foundation C0：I-001（forEach(log) 多输出下标与数组）的复现测试。
// 断言的是修复前的现状；C6（任务 7.4）按 backup-restore 规格“原有的恢复入口继续可用”改写断言。
import { format } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHarnessRestore } from '../src/cli/render/harness.js';
import { renderImport } from '../src/cli/render/registry.js';
import { renderSync } from '../src/cli/render/sync.js';

function capture(fn: () => void): string[] {
  const lines: string[] = [];
  const push = (...a: unknown[]): void => void lines.push(format(...a));
  vi.spyOn(console, 'log').mockImplementation(push);
  vi.spyOn(console, 'error').mockImplementation(push);
  fn();
  return lines;
}
afterEach(() => vi.restoreAllMocks());

describe('I-001 现状：恢复与导入的逐条输出带下标与数组', () => {
  it('harness restore', () => {
    const lines = capture(() =>
      renderHarnessRestore('dev', {
        status: 'ok',
        restoredFiles: [['已恢复 a <- a.bak'], ['已恢复 b <- b.bak']],
        restored: true,
      } as never),
    );
    expect(lines).toEqual(["已恢复 a <- a.bak 0 [ '已恢复 a <- a.bak' ]", "已恢复 b <- b.bak 0 [ '已恢复 b <- b.bak' ]"]);
  });

  it('sync --restore', () => {
    const lines = capture(() =>
      renderSync({
        restore: true,
        actions: [
          { code: 'restore.one', message: '第一条' },
          { code: 'restore.two', message: '第二条' },
        ],
      } as never),
    );
    expect(lines).toEqual(["第一条 0 [ '第一条', '第二条' ]", "第二条 1 [ '第一条', '第二条' ]"]);
  });

  it('init --apply 的吸入记录', () => {
    const lines = capture(() =>
      renderImport(
        {
          status: 'ok',
          projectOnly: false,
          source: 'S',
          registry: 'R',
          plans: [],
          applied: { migrated: ['copied x@1.0.0'], legacy: [], createdProjectConfig: false },
        } as never,
        true,
      ),
    );
    expect(lines).toContain("copied x@1.0.0 0 [ 'copied x@1.0.0' ]");
  });
});

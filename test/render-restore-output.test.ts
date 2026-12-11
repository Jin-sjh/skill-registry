// registry-foundation：I-001（forEach(log) 多输出下标与数组）。C0 写成复现测试；
// C6（任务 7.4）按 backup-restore 规格“原有的恢复入口继续可用”改为修复后的断言：逐条输出，没有下标与数组。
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

describe('原有的恢复入口继续可用：逐条输出，没有下标与数组（I-001 已修复）', () => {
  it('harness restore', () => {
    const lines = capture(() =>
      renderHarnessRestore('dev', {
        status: 'ok',
        restoredFiles: [['已恢复 a <- a.bak'], ['已恢复 b <- b.bak']],
        restored: true,
      } as never),
    );
    expect(lines).toEqual(['已恢复 a <- a.bak', '已恢复 b <- b.bak']);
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
    expect(lines).toEqual(['第一条', '第二条']);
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
    expect(lines).toContain('copied x@1.0.0');
    expect(lines.some((l) => l.includes('['))).toBe(false);
  });
});

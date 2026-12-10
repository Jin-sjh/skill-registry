// C5 任务 6.3：链接感知的备份与恢复。用真实链接（Windows 上 junction，不需要管理员权限；其他平台目录 symlink）。
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LINKS_MANIFEST, backupView, restoreView } from '../src/linking/backup.js';
import { actionCode } from '../src/sdk/result.js';

const dirLink = (target: string, at: string) =>
  symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir');

function sizeOf(p: string): number {
  let total = 0;
  for (const e of readdirSync(p)) {
    const fp = join(p, e);
    const st = lstatSync(fp);
    if (st.isSymbolicLink()) continue;
    total += st.isDirectory() ? sizeOf(fp) : st.size;
  }
  return total;
}

let root: string;
let view: string;
let big: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'link-backup-'));
  view = join(root, 'view');
  big = join(root, 'reg', 'big', '1.0.0');
  mkdirSync(big, { recursive: true });
  writeFileSync(join(big, 'SKILL.md'), '# big');
  writeFileSync(join(big, 'blob.bin'), Buffer.alloc(2 * 1024 * 1024, 1));
  mkdirSync(join(view, 'real'), { recursive: true });
  writeFileSync(join(view, 'real', 'SKILL.md'), '# real');
  dirLink(big, join(view, 'big'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('链接感知的备份', () => {
  it('含链接的视图：备份体积不随目标增大，清单记录条目与目标', () => {
    const bak = backupView(view);
    expect(sizeOf(bak)).toBeLessThan(64 * 1024);
    expect(existsSync(join(bak, 'big'))).toBe(false);
    expect(readFileSync(join(bak, 'real', 'SKILL.md'), 'utf-8')).toBe('# real');
    const manifest = JSON.parse(readFileSync(join(bak, LINKS_MANIFEST), 'utf-8'));
    expect(manifest.links).toEqual([{ path: 'big', target: big }]);
    rmSync(bak, { recursive: true, force: true });
  });

  it('恢复后仍是链接，目标内容不被复制', () => {
    const bak = backupView(view);
    rmSync(join(view, 'big'), { recursive: true, force: true });
    const out = restoreView(bak, view);
    expect(out[0]).toBe(`已恢复视图 <- ${bak}`);
    expect(actionCode(out[1])).toBe('link.restored');
    expect(lstatSync(join(view, 'big')).isSymbolicLink()).toBe(true);
    expect(realpathSync(join(view, 'big'))).toBe(realpathSync(big));
    expect(existsSync(join(view, LINKS_MANIFEST))).toBe(false);
    expect(readFileSync(join(view, 'real', 'SKILL.md'), 'utf-8')).toBe('# real');
    expect(statSync(join(big, 'blob.bin')).size).toBe(2 * 1024 * 1024); // 目标完好
    rmSync(bak, { recursive: true, force: true });
  });

  it('按调用方给出的策略重建：只有 copy 时复制，句子说明是复制策略', () => {
    const bak = backupView(view);
    const out = restoreView(bak, view, ['copy']);
    expect(out[1]).toBe(`已按复制策略恢复 ${join(view, 'big')} <- ${big}`);
    expect(actionCode(out[1])).toBe('link.restore-copied');
    expect(lstatSync(join(view, 'big')).isSymbolicLink()).toBe(false);
    rmSync(bak, { recursive: true, force: true });
  });

  it('策略不含 junction（如 codex）时不建 junction：symlink 失败即复制', () => {
    const bak = backupView(view);
    const out = restoreView(bak, view, ['symlink', 'copy']);
    // 有 symlink 权限时得到 symlink；否则复制，绝不出现 junction
    expect(['已恢复链接(symlink) ', '链接无法重建，已复制 '].some((p) => out[1].startsWith(p))).toBe(true);
    expect(out[1]).not.toContain('junction');
    rmSync(bak, { recursive: true, force: true });
  });

  it('目标已不存在：标为悬空并给出警告，不建链接', () => {
    const bak = backupView(view);
    rmSync(join(root, 'reg'), { recursive: true, force: true });
    const out = restoreView(bak, view);
    expect(out[1]).toBe(`悬空链接未恢复 ${join(view, 'big')} -> ${big}（目标不存在）`);
    expect(actionCode(out[1])).toBe('link.dangling');
    expect(existsSync(join(view, 'big'))).toBe(false);
    rmSync(bak, { recursive: true, force: true });
  });

  it('没有链接的视图：备份与改动前格式相同（无清单，内容一致）', () => {
    rmSync(join(view, 'big'), { recursive: true, force: true });
    const bak = backupView(view);
    expect(readdirSync(bak)).toEqual(['real']);
    expect(readFileSync(join(bak, 'real', 'SKILL.md'), 'utf-8')).toBe('# real');
    rmSync(bak, { recursive: true, force: true });
  });

  it('改动前生成的备份（无清单）照常恢复', () => {
    const old = join(root, 'old.bak');
    mkdirSync(join(old, 'x'), { recursive: true });
    writeFileSync(join(old, 'x', 'SKILL.md'), '# x');
    cpSync(old, join(root, 'old-copy'), { recursive: true });
    const out = restoreView(old, view);
    expect(out).toEqual([`已恢复视图 <- ${old}`]);
    expect(readdirSync(view)).toEqual(['x']);
  });
});

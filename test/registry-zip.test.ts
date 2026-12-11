// registry-foundation C1 任务 2.4：ZIP 安全解压（design D5，规格 skill-lifecycle“来源内容的路径安全”“来源内容的大小限制”）。
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_ZIP_LIMITS, entryProblem, extractZip } from '../src/registry/fetch/zip.js';
import { badZips, buildZip, goodZips, lyingBomb, skillMd, tooManyEntries, totalOver } from './_zip.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
// 返回一个空的父目录与其下尚不存在的解压目标；父目录用来核对“目标之外没有新文件”。
function target(): { parent: string; dest: string } {
  const parent = mkdtempSync(join(tmpdir(), 'sr-zip-'));
  dirs.push(parent);
  return { parent, dest: join(parent, 'out') };
}
const MB = 1024 * 1024;

describe('正常 ZIP', () => {
  it('解出的内容正确', () => {
    const { dest } = target();
    const r = extractZip(goodZips.single(), dest, { platform: 'win32' });
    expect(r).toEqual({ ok: true, files: 2, bytes: expect.any(Number) });
    expect(readFileSync(join(dest, 'demo', 'SKILL.md'), 'utf8')).toBe(skillMd('demo'));
    expect(readdirSync(join(dest, 'demo')).sort()).toEqual(['SKILL.md', 'notes.md']);
  });

  it('目录条目、嵌套目录与存储方式的条目', () => {
    const { dest } = target();
    const zip = buildZip([
      { name: 'repo-main', dir: true },
      { name: 'repo-main/a/b/c.txt', data: 'deep', method: 'store' },
      { name: 'repo-main/empty', dir: true },
    ]);
    expect(extractZip(zip, dest, { platform: 'win32' }).ok).toBe(true);
    expect(readFileSync(join(dest, 'repo-main', 'a', 'b', 'c.txt'), 'utf8')).toBe('deep');
    expect(existsSync(join(dest, 'repo-main', 'empty'))).toBe(true);
  });

  it('GitHub 式的包', () => {
    const { dest } = target();
    expect(extractZip(goodZips.github('repo', 'main'), dest, { platform: 'win32' }).ok).toBe(true);
    expect(existsSync(join(dest, 'repo-main', 'skills', 'demo', 'SKILL.md'))).toBe(true);
  });

  // 阶段 5 审查：没有设置 UTF-8 标志位的中文文件名（macOS 访达写 UTF-8、中文 Windows 资源管理器写 GBK）
  it.each([
    ['UTF-8 字节', Buffer.from('demo/参考/说明.md', 'utf8')],
    ['GBK 字节', Buffer.from([...Buffer.from('demo/'), 0xb2, 0xce, 0xbf, 0xbc, 0x2f, 0xcb, 0xb5, 0xc3, 0xf7, ...Buffer.from('.md')])],
  ])('没有 UTF-8 标志位的中文文件名（%s）：按中文名解出', (_label, nameBytes) => {
    const { dest } = target();
    const zip = buildZip([
      { name: 'demo/SKILL.md', data: skillMd('demo'), efs: false },
      { name: 'x', nameBytes, data: 'zh', efs: false },
    ]);
    expect(extractZip(zip, dest, { platform: 'win32' })).toMatchObject({ ok: true, files: 2 });
    expect(readFileSync(join(dest, 'demo', '参考', '说明.md'), 'utf8')).toBe('zh');
  });

  it('默认上限是 5000 个条目、总量 200 MB、单文件 50 MB', () => {
    expect(DEFAULT_ZIP_LIMITS).toEqual({ maxEntries: 5000, maxTotalBytes: 200 * MB, maxFileBytes: 50 * MB });
  });
});

describe('恶意 ZIP 被拒绝，不留下任何文件', () => {
  it.each(Object.keys(badZips))('%s', (key) => {
    const { parent, dest } = target();
    const r = extractZip(badZips[key](), dest, { platform: 'win32' });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toBeTruthy();
    expect(readdirSync(parent)).toEqual([]); // 目标目录已清理，父目录下没有别的新文件
  });

  it('路径穿越的条目指明是哪一个', () => {
    const { dest } = target();
    const r = extractZip(badZips.dotdotSlash(), dest, { platform: 'win32' });
    expect(!r.ok && r.entry).toBe('demo/../../outside.txt');
  });

  it('不是 ZIP 的内容', () => {
    const { parent, dest } = target();
    const r = extractZip(Buffer.from('this is not a zip file at all'), dest, { platform: 'win32' });
    expect(r.ok).toBe(false);
    expect(readdirSync(parent)).toEqual([]);
  });

  it('目标目录已存在时拒绝，不动其中内容', () => {
    const { parent } = target();
    const r = extractZip(goodZips.single(), parent, { platform: 'win32' });
    expect(r.ok).toBe(false);
    expect(existsSync(parent)).toBe(true);
  });
});

describe('条目名检查', () => {
  it('绝对路径、盘符、.. 段在任何平台都拒绝', () => {
    for (const p of ['linux', 'win32'] as const) {
      expect(entryProblem('/etc/passwd', p)).toBeTruthy();
      expect(entryProblem('C:/x', p)).toBeTruthy();
      expect(entryProblem('C:x', p)).toBeTruthy();
      expect(entryProblem('a/../b', p)).toBeTruthy();
      expect(entryProblem('a\\..\\b', p)).toBeTruthy();
      expect(entryProblem('..', p)).toBeTruthy();
      expect(entryProblem('', p)).toBeTruthy();
    }
  });

  it('冒号、保留名、以点或空格结尾只在 Windows 上拒绝', () => {
    for (const name of ['d/a:b', 'd/CON', 'd/con.txt', 'd/NUL', 'd/com1.md', 'd/LPT9', 'd/file.', 'd/file ', 'aux/x']) {
      expect(entryProblem(name, 'win32'), name).toBeTruthy();
      expect(entryProblem(name, 'linux'), name).toBeUndefined();
    }
  });

  it('普通名字通过', () => {
    for (const name of ['demo/SKILL.md', 'a/b/c.d.e', 'console/x', 'com10/x', 'dir/', '.github/x', 'a/..b/c']) {
      expect(entryProblem(name, 'win32'), name).toBeUndefined();
    }
  });
});

describe('大小限制按实际解出的字节计数', () => {
  it('条目数超限', () => {
    const { parent, dest } = target();
    const r = extractZip(tooManyEntries(11), dest, { platform: 'win32', limits: { maxEntries: 10 } });
    expect(r.ok).toBe(false);
    expect(readdirSync(parent)).toEqual([]);
  });

  it('条目头声明 1 KB、实际 2 MB：按实际大小拒绝', () => {
    const { parent, dest } = target();
    const r = extractZip(lyingBomb(2 * MB, 1024), dest, { platform: 'win32', limits: { maxFileBytes: MB } });
    expect(r.ok).toBe(false);
    expect(readdirSync(parent)).toEqual([]);
  });

  it('声明大小造假但未超限时照常解出实际内容', () => {
    const { dest } = target();
    const r = extractZip(lyingBomb(4096, 16), dest, { platform: 'win32' });
    expect(r.ok).toBe(true);
    expect(readFileSync(join(dest, 'demo', 'blob.bin')).length).toBe(4096);
  });

  it('每个文件都不超限，但总量超限', () => {
    const { parent, dest } = target();
    const r = extractZip(totalOver(3, MB), dest, { platform: 'win32', limits: { maxFileBytes: 2 * MB, maxTotalBytes: 2.5 * MB } });
    expect(r.ok).toBe(false);
    expect(readdirSync(parent)).toEqual([]);
  });

  it('默认上限下的压缩炸弹（实际 51 MB）', () => {
    const { parent, dest } = target();
    const r = extractZip(lyingBomb(51 * MB, 1024), dest, { platform: 'win32' });
    expect(r.ok).toBe(false);
    expect(readdirSync(parent)).toEqual([]);
  });
});

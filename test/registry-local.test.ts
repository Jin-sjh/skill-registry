// registry-foundation C1 任务 2.5：本地来源取用（design D4、D5，规格 skill-lifecycle“来源内容的路径安全”的本地部分）。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { copyLocalSource } from '../src/registry/fetch/local.js';
import { hashTree } from '../src/registry/hash.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function temp(): string {
  const d = mkdtempSync(join(tmpdir(), 'sr-local-'));
  dirs.push(d);
  return d;
}
function write(root: string, rel: string, content: string): void {
  const p = join(root, ...rel.split('/'));
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, content);
}

describe('copyLocalSource', () => {
  it('复制全部文件，跳过 .git，复制前后树哈希相同', () => {
    const src = temp();
    const parent = temp();
    const dest = join(parent, 'out');
    write(src, 'SKILL.md', '---\nname: demo\n---\n');
    write(src, 'scripts/run.sh', 'echo hi');
    write(src, '.git/config', '[core]');
    write(src, 'scripts/.git/HEAD', 'ref');
    const r = copyLocalSource(src, dest);
    expect(r).toEqual({ ok: true, files: 2 });
    expect(readdirSync(dest).sort()).toEqual(['SKILL.md', 'scripts']);
    expect(readdirSync(join(dest, 'scripts'))).toEqual(['run.sh']);
    expect(readFileSync(join(dest, 'scripts', 'run.sh'), 'utf8')).toBe('echo hi');
    expect(hashTree(dest)).toEqual(hashTree(src));
  });

  it('来源含 junction 时拒绝并列出，不复制任何内容', () => {
    const src = temp();
    const outside = temp();
    const parent = temp();
    write(src, 'SKILL.md', 'x');
    write(outside, 'secret.txt', 's');
    mkdirSync(join(src, 'sub'));
    symlinkSync(outside, join(src, 'sub', 'linked'), 'junction');
    const r = copyLocalSource(src, join(parent, 'out'));
    expect(r).toEqual({ ok: false, code: 'links', links: ['sub/linked'] });
    expect(readdirSync(parent)).toEqual([]);
  });

  it('来源不存在或不是目录', () => {
    const parent = temp();
    expect(copyLocalSource(join(parent, 'nope'), join(parent, 'out'))).toEqual({ ok: false, code: 'not-found' });
    write(parent, 'file.txt', 'x');
    expect(copyLocalSource(join(parent, 'file.txt'), join(parent, 'out'))).toEqual({ ok: false, code: 'not-found' });
    expect(existsSync(join(parent, 'out'))).toBe(false);
  });

  it('目标已存在时拒绝，不动其中内容', () => {
    const src = temp();
    const dest = temp();
    write(src, 'SKILL.md', 'x');
    write(dest, 'keep.txt', 'k');
    expect(copyLocalSource(src, dest)).toEqual({ ok: false, code: 'target' });
    expect(readdirSync(dest)).toEqual(['keep.txt']);
  });

  it('来源自身是一个链接时拒绝', () => {
    const real = temp();
    const parent = temp();
    write(real, 'SKILL.md', 'x');
    const link = join(parent, 'src-link');
    symlinkSync(real, link, 'junction');
    const r = copyLocalSource(link, join(parent, 'out'));
    expect(r).toEqual({ ok: false, code: 'links', links: ['.'] });
  });
});

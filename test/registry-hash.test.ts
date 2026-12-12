// registry-foundation C1 任务 2.1：稳定的树哈希（design D4，规格 skill-lifecycle“记录每个版本的来源与内容哈希”）。
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { hashTree, walkTree } from '../src/registry/hash.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function temp(): string {
  const d = mkdtempSync(join(tmpdir(), 'sr-hash-'));
  dirs.push(d);
  return d;
}
function write(root: string, rel: string, content: string): void {
  const p = join(root, ...rel.split('/'));
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, content);
}

describe('hashTree', () => {
  it('与创建顺序无关', () => {
    const a = temp();
    const b = temp();
    write(a, 'SKILL.md', 'x');
    write(a, 'sub/z.txt', 'z');
    write(a, 'sub/a.txt', 'a');
    write(b, 'sub/a.txt', 'a');
    write(b, 'SKILL.md', 'x');
    write(b, 'sub/z.txt', 'z');
    const ha = hashTree(a);
    expect(ha).toEqual(hashTree(b));
    expect(ha.ok && ha.hash).toMatch(/^tree:sha256:[0-9a-f]{64}$/);
  });

  it('文件改名、内容不变时哈希改变', () => {
    const a = temp();
    write(a, 'SKILL.md', 'x');
    write(a, 'notes.md', 'n');
    const before = hashTree(a);
    renameSync(join(a, 'notes.md'), join(a, 'other.md'));
    expect(hashTree(a)).not.toEqual(before);
  });

  it('内容移到另一个文件（拼接相同）时哈希改变', () => {
    const a = temp();
    const b = temp();
    write(a, 'a.txt', 'ab');
    write(a, 'b.txt', '');
    write(b, 'a.txt', 'a');
    write(b, 'b.txt', 'b');
    expect(hashTree(a)).not.toEqual(hashTree(b));
  });

  it('跳过 .git 目录', () => {
    const a = temp();
    const b = temp();
    write(a, 'SKILL.md', 'x');
    write(b, 'SKILL.md', 'x');
    write(b, '.git/config', '[core]');
    write(b, 'sub/.git/HEAD', 'ref');
    expect(hashTree(a)).toEqual(hashTree(b));
    expect(walkTree(b).files).toEqual(['SKILL.md']);
  });

  it('含 junction 时不计算，列出这些条目', () => {
    const a = temp();
    const target = temp();
    write(a, 'SKILL.md', 'x');
    write(target, 'big.bin', 'y');
    symlinkSync(target, join(a, 'linked'), 'junction');
    const r = hashTree(a);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.links).toEqual(['linked']);
  });

  it('空目录不影响结果，相对路径用正斜杠', () => {
    const a = temp();
    const b = temp();
    write(a, 'sub/deep/f.txt', 'f');
    write(b, 'sub/deep/f.txt', 'f');
    mkdirSync(join(b, 'empty'));
    expect(hashTree(a)).toEqual(hashTree(b));
    expect(walkTree(a).files).toEqual(['sub/deep/f.txt']);
  });
});

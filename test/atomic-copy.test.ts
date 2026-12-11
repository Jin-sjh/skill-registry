// C5 任务 6.2：原子复制。复制中途失败、残留清理、改名被占用。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { realFs, type FsOps } from '../src/linking/fs-ops.js';
import { materialize } from '../src/materialize.js';
import { actionCode } from '../src/sdk/result.js';
import type { ResolvedSkill } from '../src/types.js';

let root: string;
let view: string;
let skills: ResolvedSkill[];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'atomic-copy-'));
  view = join(root, 'view');
  skills = ['a', 'b'].map((n) => {
    const dir = join(root, 'reg', n, '2.0.0');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), `# ${n} v2`);
    return { name: n, version: '2.0.0', dir, dependsOn: [] };
  });
  // 视图里已有旧版本的 a
  mkdirSync(join(view, 'a'), { recursive: true });
  writeFileSync(join(view, 'a', 'SKILL.md'), '# a v1');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const copyOnly = { autoOrder: ['copy' as const] };

describe('原子复制', () => {
  it('复制中途失败：目标保持原样，不留半成品，其余技能照常处理', () => {
    const ops: FsOps = {
      ...realFs,
      copyDir: (src, dst) => {
        if (src.includes(join('reg', 'a'))) {
          mkdirSync(dst);
          writeFileSync(join(dst, 'half'), 'x');
          throw Object.assign(new Error('EIO'), { code: 'EIO' });
        }
        realFs.copyDir(src, dst);
      },
    };
    const out = materialize(skills, 'auto', false, false, view, 'SKILL.md', 'dir', { ...copyOnly, ops });
    expect(out[0]).toBe(`复制失败 ${join(view, 'a')}: EIO（保留原条目）`);
    expect(actionCode(out[0])).toBe('link.copy.failed');
    expect(actionCode(out[1])).toBe('link.copy');
    expect(readFileSync(join(view, 'a', 'SKILL.md'), 'utf-8')).toBe('# a v1');
    expect(readFileSync(join(view, 'b', 'SKILL.md'), 'utf-8')).toBe('# b v2');
    expect(readdirSync(view).sort()).toEqual(['a', 'b']);
  });

  it('成功时旧条目被替换，不留临时或待删除目录', () => {
    materialize(skills, 'auto', false, false, view, 'SKILL.md', 'dir', copyOnly);
    expect(readFileSync(join(view, 'a', 'SKILL.md'), 'utf-8')).toBe('# a v2');
    expect(readdirSync(view).sort()).toEqual(['a', 'b']);
  });

  it('点开头的残留不被当作技能（不会被 prune 报告），重建开始时被清理，其他隐藏项不动', () => {
    for (const d of ['.a.tmp-123-4', '.b.old-5-6', '.keep', '.a.tmp-x']) {
      mkdirSync(join(view, d), { recursive: true });
      writeFileSync(join(view, d, 'SKILL.md'), '# residue');
    }
    const dry = materialize([], 'auto', true, true, view, 'SKILL.md', 'dir', copyOnly);
    expect(dry).toEqual([`[dry-run] 将移除 ${join(view, 'a')}`]);
    const out = materialize(skills, 'auto', false, false, view, 'SKILL.md', 'dir', copyOnly);
    expect(out.filter((m) => actionCode(m) === 'view.residue-cleaned').sort()).toEqual(
      [`已清理残留 ${join(view, '.a.tmp-123-4')}`, `已清理残留 ${join(view, '.b.old-5-6')}`].sort(),
    );
    expect(readdirSync(view).sort()).toEqual(['.a.tmp-x', '.keep', 'a', 'b']);
  });

  it('换入时目录被占用（EBUSY）：保留旧条目，记录失败，其余技能继续', () => {
    const ops: FsOps = {
      ...realFs,
      rename: (from, to) => {
        if (from === join(view, 'a')) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
        realFs.rename(from, to);
      },
    };
    const out = materialize(skills, 'auto', false, false, view, 'SKILL.md', 'dir', { ...copyOnly, ops });
    expect(out[0]).toBe(`复制失败 ${join(view, 'a')}: EBUSY（保留原条目）`);
    expect(readFileSync(join(view, 'a', 'SKILL.md'), 'utf-8')).toBe('# a v1');
    expect(existsSync(join(view, 'b', 'SKILL.md'))).toBe(true);
    expect(readdirSync(view).sort()).toEqual(['a', 'b']);
  });

  it('dir 风格默认 symlink 的复制回退同样是原子的：句子与改动前相同', () => {
    const ops: FsOps = {
      ...realFs,
      symlink: () => {
        throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
      },
    };
    const out = materialize(skills, 'symlink', false, false, view, 'SKILL.md', 'dir', { ops });
    expect(out[0]).toBe(`copy(symlink 不可用，已复制) ${skills[0].dir} -> ${join(view, 'a')}`);
    expect(readFileSync(join(view, 'a', 'SKILL.md'), 'utf-8')).toBe('# a v2');
    expect(readdirSync(view).sort()).toEqual(['a', 'b']);
  });
});

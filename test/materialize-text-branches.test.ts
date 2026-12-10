// C0 特征测试：materialize / restoreView 每个输出分支的整句文字（agent-adapter-sdk 任务 1.3）。
// 基线脚本只覆盖“symlink 不可用 → copy(…)”变体，这里用 mock 的 symlinkSync 驱动成功与失败两种分支。
// 渲染层与动作条目结构化之后，这些句子必须逐字不变。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizer } from './_norm.js';

const sym = vi.hoisted(() => ({ mode: 'fail' as 'ok' | 'fail' }));
vi.mock('node:fs', async (orig) => {
  const real = await orig<typeof import('node:fs')>();
  return {
    ...real,
    symlinkSync: (...args: Parameters<typeof real.symlinkSync>) => {
      if (sym.mode === 'fail') throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
      // 成功分支只关心输出文字，不真的建链接；在目标处放一个占位目录，
      // 让 C5 起“先在临时名下建链接再改名换入”的流程能走完（期望的句子不变）
      real.mkdirSync(String(args[1]), { recursive: true });
    },
  };
});

import { materialize, restoreView } from '../src/materialize.js';
import type { ResolvedSkill } from '../src/types.js';

let root: string;
let view: string;
let norm: (s: string) => string;
let skills: ResolvedSkill[];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'mat-text-'));
  view = join(root, 'view');
  norm = normalizer({ '<T>': root });
  skills = ['a', 'b'].map((n) => {
    const dir = join(root, 'reg', n, '1.0.0');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), `# ${n}`);
    writeFileSync(join(dir, 'extra.txt'), n);
    return { name: n, version: '1.0.0', dir, dependsOn: [] };
  });
  // 视图里有一个多余的受管项 x
  mkdirSync(join(view, 'x'), { recursive: true });
  writeFileSync(join(view, 'x', 'SKILL.md'), '# x');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const run = (...args: Parameters<typeof materialize> extends [infer _S, ...infer R] ? R : never) =>
  materialize(skills, ...args).map(norm);

describe('materialize 输出文字', () => {
  it('dry-run：symlink 与 copy 预览、prune 预览', () => {
    sym.mode = 'ok';
    expect({
      symlinkDry: run('symlink', false, true, view, 'SKILL.md', 'dir'),
      copyDryPrune: run('copy', true, true, view, 'SKILL.md', 'dir'),
    }).toMatchSnapshot();
  });

  it('未 prune 保留与已移除', () => {
    sym.mode = 'ok';
    const kept = run('symlink', false, false, view, 'SKILL.md', 'dir');
    mkdirSync(join(view, 'x'), { recursive: true });
    writeFileSync(join(view, 'x', 'SKILL.md'), '# x');
    const pruned = run('symlink', true, false, view, 'SKILL.md', 'dir');
    expect({ kept, pruned }).toMatchSnapshot();
  });

  it('dir 风格：symlink 成功与不可用回退复制', () => {
    sym.mode = 'ok';
    const ok = run('symlink', false, false, view, 'SKILL.md', 'dir');
    sym.mode = 'fail';
    const fallback = run('symlink', false, false, view, 'SKILL.md', 'dir');
    expect({ ok, fallback }).toMatchSnapshot();
  });

  it('contents 风格：symlink 成功与不可用回退复制', () => {
    sym.mode = 'ok';
    const ok = run('symlink', false, false, view, 'SKILL.md', 'contents');
    sym.mode = 'fail';
    const fallback = run('symlink', false, false, view, 'SKILL.md', 'contents');
    expect({ ok, fallback }).toMatchSnapshot();
  });

  it('copy 模式', () => {
    sym.mode = 'ok';
    expect(run('copy', false, false, view, 'SKILL.md', 'dir')).toMatchSnapshot();
  });
});

describe('restoreView 输出文字', () => {
  it('备份不存在与已恢复', () => {
    const missing = restoreView(join(root, 'nope'), view).map(norm);
    const bak = join(root, 'view.bak.2026-01-01T00-00-00-000Z');
    mkdirSync(bak, { recursive: true });
    writeFileSync(join(bak, 'f.txt'), '1');
    const restored = restoreView(bak, view).map(norm);
    expect({ missing, restored }).toMatchSnapshot();
  });
});

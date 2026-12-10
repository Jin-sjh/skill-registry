// C5 任务 6.1：链接策略与 link = auto。用注入的 fsOps 模拟 symlink / junction 的成功与失败。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveAdapter } from '../src/adapters/load.js';
import { defaultConfig, loadConfig, saveConfig } from '../src/config.js';
import { realFs, type FsOps } from '../src/linking/fs-ops.js';
import { autoOrderFor, placeEntry } from '../src/linking/strategy.js';
import { materialize } from '../src/materialize.js';
import { actionCode } from '../src/sdk/result.js';
import type { ResolvedSkill } from '../src/types.js';

let root: string;
let view: string;
let skills: ResolvedSkill[];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'link-strategy-'));
  view = join(root, 'view');
  mkdirSync(view, { recursive: true });
  skills = ['a', 'b'].map((n) => {
    const dir = join(root, 'reg', n, '1.0.0');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), `# ${n}`);
    return { name: n, version: '1.0.0', dir, dependsOn: [] };
  });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

interface Call {
  src: string;
  dst: string;
  type?: string;
}

// symlink 一律 EPERM；junction 按 junctionOk 决定；成功时在目标处放一个占位目录
function fakeOps(junctionOk: boolean, calls: Call[]): FsOps {
  return {
    ...realFs,
    symlink: (src, dst, type) => {
      calls.push({ src, dst, type });
      if (type === 'junction' && junctionOk) {
        mkdirSync(dst);
        return;
      }
      throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
    },
  };
}

describe('autoOrderFor：按适配描述与平台给出顺序', () => {
  it('claude-code 在 win32 上依次 symlink、junction、copy；其他平台不含 junction', () => {
    const a = resolveAdapter('claude-code', root);
    expect(autoOrderFor(a, 'win32')).toEqual(['symlink', 'junction', 'copy']);
    expect(autoOrderFor(a, 'linux')).toEqual(['symlink', 'copy']);
  });

  it('codex 的顺序不含 junction', () => {
    expect(autoOrderFor(resolveAdapter('codex', root), 'win32')).toEqual(['symlink', 'copy']);
  });

  it('描述没有 auto 时退回 symlink、copy', () => {
    expect(autoOrderFor(resolveAdapter('workbuddy', root), 'win32')).toEqual(['symlink', 'copy']);
  });
});

describe('placeEntry：依次尝试', () => {
  it('symlink EPERM → junction：条目指向绝对路径，动作 code 为 link.junction', () => {
    const calls: Call[] = [];
    const msg = placeEntry(skills[0].dir, join(view, 'a'), ['symlink', 'junction', 'copy'], 'dir', fakeOps(true, calls));
    expect(msg.startsWith('junction ')).toBe(true);
    expect(actionCode(msg)).toBe('link.junction');
    expect(calls.map((c) => c.type)).toEqual(['dir', 'junction']);
    expect(isAbsolute(calls[1].src)).toBe(true);
    expect(existsSync(join(view, 'a'))).toBe(true);
    expect(readdirSync(view)).toEqual(['a']); // 不留临时名
  });

  it('symlink 与 junction 都失败 → 复制，句子说明原因', () => {
    const msg = placeEntry(skills[0].dir, join(view, 'a'), ['symlink', 'junction', 'copy'], 'dir', fakeOps(false, []));
    expect(msg).toBe(`copy(symlink、junction 不可用，已复制) ${skills[0].dir} -> ${join(view, 'a')}`);
    expect(actionCode(msg)).toBe('link.copy-fallback');
    expect(existsSync(join(view, 'a', 'SKILL.md'))).toBe(true);
  });

  it('codex 顺序下 symlink 失败直接复制，不尝试 junction', () => {
    const calls: Call[] = [];
    const order = autoOrderFor(resolveAdapter('codex', root), 'win32');
    const msg = placeEntry(skills[0].dir, join(view, 'a'), order, 'contents', fakeOps(true, calls));
    expect(msg.startsWith('copy(symlink 不可用，已复制) ')).toBe(true);
    expect(calls.some((c) => c.type === 'junction')).toBe(false);
  });
});

describe('materialize：link 取值', () => {
  it('auto 按给定顺序落地', () => {
    const out = materialize(skills, 'auto', false, false, view, 'SKILL.md', 'contents', {
      autoOrder: ['symlink', 'junction', 'copy'],
      ops: fakeOps(true, []),
    });
    expect(out.map(actionCode)).toEqual(['link.junction', 'link.junction']);
  });

  it('默认 symlink 下（dir 与 contents 两种风格）不出现 junction，即使给了 auto 顺序', () => {
    for (const style of ['dir', 'contents'] as const) {
      const calls: Call[] = [];
      const v = join(root, `view-${style}`);
      const out = materialize(skills, 'symlink', false, false, v, 'SKILL.md', style, {
        autoOrder: ['symlink', 'junction', 'copy'],
        ops: fakeOps(true, calls),
      });
      expect(calls.some((c) => c.type === 'junction')).toBe(false);
      expect(out.every((m) => !m.startsWith('junction '))).toBe(true);
    }
  });

  it('dry-run 句子带 auto', () => {
    const out = materialize(skills, 'auto', false, true, view);
    expect(out[0]).toBe(`[dry-run] 将 auto ${skills[0].dir} -> ${join(view, 'a')}`);
    expect(actionCode(out[0])).toBe('link.dry-run');
  });
});

describe('配置取值', () => {
  it('auto 能读写；新建配置默认仍是 symlink；未知值按 symlink', () => {
    expect(defaultConfig().link).toBe('symlink');
    const p = join(root, 'config.toml');
    saveConfig({ ...defaultConfig(), link: 'auto' }, p);
    expect(loadConfig(p).link).toBe('auto');
    writeFileSync(p, 'link = "weird"\n');
    expect(loadConfig(p).link).toBe('symlink');
  });
});

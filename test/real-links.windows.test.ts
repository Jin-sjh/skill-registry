// C5 任务 6.5：真实 Windows junction（Node 运行时）。Electron 运行时由 scripts/real-links-electron.mjs 跑同一组检查。
// 全部在临时目录内进行，不触碰真实用户目录。
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { backupView, restoreView } from '../src/linking/backup.js';
import { materialize } from '../src/materialize.js';
import { actionCode } from '../src/sdk/result.js';
import { createClient } from '../src/sdk/index.js';
import type { ResolvedSkill } from '../src/types.js';

const win = process.platform === 'win32';
let root: string;
let view: string;
let skill: ResolvedSkill;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'real-links-'));
  view = join(root, 'view');
  mkdirSync(view, { recursive: true });
  const dir = join(root, 'reg', 'a', '1.0.0');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), '# a');
  writeFileSync(join(dir, 'data.txt'), 'keep me');
  skill = { name: 'a', version: '1.0.0', dir, dependsOn: [] };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe.skipIf(!win)('真实 junction（Node）', () => {
  it('不需要管理员权限即可创建；lstat 报告为符号链接，realpath 指向目标', () => {
    const at = join(view, 'a');
    symlinkSync(skill.dir, at, 'junction');
    expect(lstatSync(at).isSymbolicLink()).toBe(true);
    expect(realpathSync(at)).toBe(realpathSync(skill.dir));
  });

  it('删除 junction 不穿透目标（rmSync 与 prune 两条路径）', () => {
    const at = join(view, 'a');
    symlinkSync(skill.dir, at, 'junction');
    rmSync(at, { recursive: true, force: true });
    expect(existsSync(at)).toBe(false);
    expect(readdirSync(skill.dir).sort()).toEqual(['SKILL.md', 'data.txt']);

    symlinkSync(skill.dir, at, 'junction');
    const out = materialize([], 'symlink', true, false, view);
    expect(out).toEqual([`已移除 ${at}`]);
    expect(readdirSync(skill.dir).sort()).toEqual(['SKILL.md', 'data.txt']);
  });

  it('悬空 junction：exists 为假、lstat 仍可读；带 prune 的同步跳过它', () => {
    const target = join(root, 'vanish');
    mkdirSync(target);
    writeFileSync(join(target, 'SKILL.md'), '# v');
    const at = join(view, 'v');
    symlinkSync(target, at, 'junction');
    rmSync(target, { recursive: true });
    expect(existsSync(at)).toBe(false);
    expect(lstatSync(at).isSymbolicLink()).toBe(true);
    expect(materialize([], 'symlink', true, false, view)).toEqual([]);
    expect(lstatSync(at).isSymbolicLink()).toBe(true);
  });

  it('含 junction 的视图：备份只记清单，恢复后仍是 junction', () => {
    const at = join(view, 'a');
    symlinkSync(skill.dir, at, 'junction');
    const bak = backupView(view);
    expect(existsSync(join(bak, 'a'))).toBe(false);
    rmSync(view, { recursive: true, force: true });
    const out = restoreView(bak, view);
    expect(actionCode(out[1])).toBe('link.restored');
    expect(lstatSync(at).isSymbolicLink()).toBe(true);
    expect(realpathSync(at)).toBe(realpathSync(skill.dir));
    rmSync(bak, { recursive: true, force: true });
  });

  it('auto 回退链：无 symlink 权限时得到 junction（有权限时得到 symlink），条目都是链接', () => {
    const out = materialize([skill], 'auto', false, false, view, 'SKILL.md', 'dir', {
      autoOrder: ['symlink', 'junction', 'copy'],
    });
    expect(['link.symlink', 'link.junction']).toContain(actionCode(out[0]));
    expect(lstatSync(join(view, 'a')).isSymbolicLink()).toBe(true);
    expect(readdirSync(view)).toEqual(['a']);
  });
});

// registry-foundation C5 任务 6.3：doctor --fix 在真实 junction 上重建悬空链接。
describe.skipIf(!win)('doctor --fix：真实 junction 悬空后重建', () => {
  it('junction 指向已不存在的目录 → 重建为指向注册表版本目录的链接，备份里记有原链接', () => {
    const home = join(root, 'home');
    const dir = join(home, '.skills-registry', 'a', '1.0.0');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), ['---', 'name: a', 'version: 1.0.0', '---', '# a'].join('\n'));
    const c = createClient({ agent: 'claude-code', home, env: {} });
    c.settings.set({ mode: 'strict', link: 'auto' });
    c.scene.add('a');
    const at = join(home, '.claude', 'skills', 'a');
    rmSync(at, { recursive: true, force: true });
    symlinkSync(join(root, 'gone'), at, 'junction');
    expect(c.links.status().entries[0].state).toBe('dangling');

    const r = c.doctor.fix();
    expect(r.fixed).toMatchObject([{ name: 'a', was: 'dangling', ok: true, overwritten: false }]);
    expect(lstatSync(at).isSymbolicLink() || readdirSync(at).every((e) => lstatSync(join(at, e)).isSymbolicLink())).toBe(true);
    expect(c.links.status().entries[0].state).toBe('link');
    expect(existsSync(join(r.backups[0].backup, '.skills-links.json'))).toBe(true);
    expect(r.after.summary.error).toBe(0);
  });
});

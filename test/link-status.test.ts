// C5 任务 6.4：链接状态查询的六种状态（Windows 上 junction 报告为 link）。
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { linkStatus } from '../src/linking/status.js';
import { createClient } from '../src/sdk/index.js';
import type { ResolvedSkill } from '../src/types.js';

const dirLink = (target: string, at: string) =>
  symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir');

let root: string;
let view: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'link-status-'));
  view = join(root, 'view');
  mkdirSync(view, { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function skill(name: string): ResolvedSkill {
  const dir = join(root, 'reg', name, '1.0.0');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `# ${name}`);
  return { name, version: '1.0.0', dir, dependsOn: [] };
}

describe('linkStatus', () => {
  it('link、dangling、copy、copy-stale、foreign、missing', () => {
    const names = ['linked', 'gone', 'copied', 'stale', 'other', 'absent'];
    const skills = names.map(skill);
    const [linked, gone, copied, stale, other] = skills;
    dirLink(linked.dir, join(view, 'linked'));
    // 悬空：链接指向一个随后被删除的目录
    const tmpTarget = join(root, 'vanish');
    mkdirSync(tmpTarget);
    dirLink(tmpTarget, join(view, 'gone'));
    rmSync(tmpTarget, { recursive: true });
    void gone;
    cpSync(copied.dir, join(view, 'copied'), { recursive: true });
    cpSync(stale.dir, join(view, 'stale'), { recursive: true });
    writeFileSync(join(view, 'stale', 'SKILL.md'), '# changed');
    mkdirSync(join(view, 'other'));
    writeFileSync(join(view, 'other', 'README.md'), 'not ours');
    void other;

    // stale 由本系统写入过（在 lock 里）；other 不在 lock 里
    const out = linkStatus(skills, view, 'SKILL.md', new Set(['linked', 'copied', 'stale']));
    expect(out.map((e) => [e.name, e.state])).toEqual([
      ['linked', 'link'],
      ['gone', 'dangling'],
      ['copied', 'copy'],
      ['stale', 'copy-stale'],
      ['other', 'foreign'],
      ['absent', 'missing'],
    ]);
  });

  it('含 SKILL.md、内容不同的同名目录：在 lock 里为 copy-stale，不在 lock 里（或没有 lock）为 foreign', () => {
    const s = skill('mine');
    mkdirSync(join(view, 'mine'));
    writeFileSync(join(view, 'mine', 'SKILL.md'), '# user wrote this');
    expect(linkStatus([s], view, 'SKILL.md', new Set(['mine']))[0].state).toBe('copy-stale');
    expect(linkStatus([s], view, 'SKILL.md', new Set(['other']))[0].state).toBe('foreign');
    expect(linkStatus([s], view)[0].state).toBe('foreign');
  });

  it('链接指向别处报告为 foreign', () => {
    const s = skill('a');
    const elsewhere = join(root, 'elsewhere');
    mkdirSync(elsewhere);
    dirLink(elsewhere, join(view, 'a'));
    expect(linkStatus([s], view)[0].state).toBe('foreign');
  });
});

describe('client.links.status', () => {
  it('空环境返回全局范围的空列表；没有项目根时项目范围为空', () => {
    const c = createClient({ agent: 'workbuddy', home: root, env: {} });
    const g = c.links.status();
    expect(g.scope).toBe('global');
    expect(g.entries).toEqual([]);
    expect(g.errors).toEqual([]);
    expect(c.links.status('project')).toEqual({ scope: 'project', entries: [], errors: [], unmanaged: [] });
  });
});

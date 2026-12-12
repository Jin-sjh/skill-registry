// registry-foundation C1 任务 2.6：安装事务与残留清理（design D5，规格 skill-lifecycle“技能名与版本校验”
// “同名同版本已存在时不覆盖”“写入注册表是原子的”）。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { realFs } from '../src/linking/fs-ops.js';
import type { FsOps } from '../src/linking/fs-ops.js';
import { listSkills } from '../src/registry.js';
import { SOURCES_FILE, readSources } from '../src/registry/sources.js';
import {
  cleanStaleStaging,
  commitInstall,
  findSkillDirs,
  inspectSkill,
  planInstall,
  stagingDir,
} from '../src/registry/txn.js';
import type { Candidate, InstallPlan } from '../src/registry/txn.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function temp(): string {
  const d = mkdtempSync(join(tmpdir(), 'sr-txn-'));
  dirs.push(d);
  return d;
}
function write(root: string, rel: string, content: string): void {
  const p = join(root, ...rel.split('/'));
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, content);
}
const md = (fm: string): string => `---\n${fm}\n---\n\n# body\n`;
function skill(root: string, rel: string, name: string, version?: string): void {
  write(root, `${rel ? `${rel}/` : ''}SKILL.md`, md(`name: ${name}${version ? `\nversion: ${version}` : ''}`));
  write(root, `${rel ? `${rel}/` : ''}notes.md`, `notes ${name}`);
}
// 目录树快照：相对路径 → 内容（目录记为 <dir>）
function snapshot(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (abs: string, rel: string): void => {
    for (const name of readdirSync(abs).sort()) {
      const a = join(abs, name);
      const r = rel ? `${rel}/${name}` : name;
      if (statSync(a).isDirectory()) {
        out[r] = '<dir>';
        walk(a, r);
      } else out[r] = readFileSync(a, 'utf8');
    }
  };
  if (existsSync(root)) walk(root, '');
  return out;
}
const SOURCE = { kind: 'local' as const, location: '/src' };
const NOW = '2026-12-11T08:00:00.000Z';
function ok(c: ReturnType<typeof inspectSkill>): Candidate {
  if (!c.ok) throw new Error(`期望合格的技能，实际: ${c.reason}`);
  return c.candidate;
}
function stage(base: string, build: (dir: string) => void): string {
  const dir = stagingDir(base, 4242);
  mkdirSync(dir, { recursive: true });
  build(dir);
  return dir;
}

describe('findSkillDirs', () => {
  it('找到含 SKILL.md 的目录后不再向下', () => {
    const s = temp();
    skill(s, 'skills/alpha', 'alpha');
    skill(s, 'skills/alpha/inner', 'inner');
    skill(s, 'skills/beta', 'beta');
    write(s, 'README.md', 'x');
    expect(findSkillDirs(s)).toEqual(['skills/alpha', 'skills/beta']);
  });

  it('根目录本身就是技能时只有它', () => {
    const s = temp();
    skill(s, '', 'root');
    skill(s, 'sub', 'sub');
    expect(findSkillDirs(s)).toEqual(['']);
  });

  it('没有技能时为空', () => {
    const s = temp();
    write(s, 'a/b.txt', 'x');
    expect(findSkillDirs(s)).toEqual([]);
  });
});

describe('inspectSkill：名字与版本校验', () => {
  it('取 frontmatter 的 name 与 version，算出树哈希与脚本列表', () => {
    const s = temp();
    skill(s, 'skills/demo', 'demo', '1.2.0-beta.1');
    write(s, 'skills/demo/scripts/run.sh', 'echo');
    write(s, 'skills/demo/tool.PY', 'print()');
    const c = ok(inspectSkill(s, 'skills/demo'));
    expect(c).toMatchObject({ name: 'demo', version: '1.2.0-beta.1', subpath: 'skills/demo', files: 4 });
    expect(c.hash).toMatch(/^tree:sha256:[0-9a-f]{64}$/);
    expect(c.scripts).toEqual(['scripts/run.sh', 'tool.PY']);
  });

  it('缺省：名字用目录名，版本用 0.0.0', () => {
    const s = temp();
    write(s, 'my-skill/SKILL.md', md('description: x'));
    expect(ok(inspectSkill(s, 'my-skill'))).toMatchObject({ name: 'my-skill', version: '0.0.0' });
  });

  it('根目录没有 name 时用调用方给的名字，没有就拒绝', () => {
    const s = temp();
    write(s, 'SKILL.md', md('description: x'));
    expect(ok(inspectSkill(s, '', { rootName: 'from-path' })).name).toBe('from-path');
    expect(inspectSkill(s, '').ok).toBe(false);
  });

  it.each([
    ['../evil', '1.0.0'],
    ['.hidden', '1.0.0'],
    ['trailing.', '1.0.0'],
    ['has space', '1.0.0'],
    ['a/b', '1.0.0'],
    ['demo', '1.0'],
    ['demo', 'v1.0.0'],
    ['demo', '1.0.0+build'],
    ['demo', '..'],
  ])('拒绝 name=%s version=%s', (name, version) => {
    const s = temp();
    write(s, 'x/SKILL.md', md(`name: ${name}\nversion: ${version}`));
    const r = inspectSkill(s, 'x');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toBeTruthy();
  });

  it('SKILL.md 没有 frontmatter 时拒绝', () => {
    const s = temp();
    write(s, 'x/SKILL.md', '# just a title\n');
    expect(inspectSkill(s, 'x').ok).toBe(false);
  });
});

describe('planInstall：同名同版本已存在时不覆盖', () => {
  it('新版本、内容相同、内容不同三种状态', () => {
    const reg = temp();
    const s = temp();
    skill(reg, 'same/1.0.0', 'same', '1.0.0');
    skill(reg, 'diff/1.0.0', 'diff', '1.0.0');
    skill(s, 'same', 'same', '1.0.0');
    skill(s, 'diff', 'diff', '1.0.0');
    write(s, 'diff/extra.md', 'changed');
    skill(s, 'fresh', 'fresh', '2.0.0');
    const before = snapshot(reg);
    const plans = planInstall(reg, ['same', 'diff', 'fresh'].map((d) => ok(inspectSkill(s, d))));
    expect(plans.map((p) => [p.candidate.name, p.status])).toEqual([
      ['same', 'exists-same'],
      ['diff', 'conflict'],
      ['fresh', 'new'],
    ]);
    expect(plans[2].target).toBe(join(reg, 'fresh', '2.0.0'));
    expect(snapshot(reg)).toEqual(before); // 只读
  });

  it('已装版本的目录名与 frontmatter 版本不同时也能认出', () => {
    const reg = temp();
    const s = temp();
    skill(reg, 'demo/latest', 'demo', '1.0.0'); // 目录名 latest，frontmatter 1.0.0
    skill(s, 'demo', 'demo', '1.0.0');
    const [p] = planInstall(reg, [ok(inspectSkill(s, 'demo'))]);
    expect(p.status).toBe('exists-same');
  });

  it('同一批里重复的 name@version 标为 duplicate', () => {
    const reg = temp();
    const s = temp();
    skill(s, 'a/demo', 'demo', '1.0.0');
    skill(s, 'b/demo', 'demo', '1.0.0');
    const plans = planInstall(reg, [ok(inspectSkill(s, 'a/demo')), ok(inspectSkill(s, 'b/demo'))]);
    expect(plans.map((p) => p.status)).toEqual(['new', 'duplicate']);
  });
});

describe('commitInstall：改名换入与回滚', () => {
  function prepared(): { reg: string; staging: string; plans: InstallPlan[] } {
    const reg = temp();
    skill(reg, 'old/1.0.0', 'old', '1.0.0');
    const staging = stage(reg, (d) => {
      skill(d, 'alpha', 'alpha', '1.0.0');
      skill(d, 'beta', 'beta', '0.2.0');
    });
    const plans = planInstall(reg, ['alpha', 'beta'].map((d) => ok(inspectSkill(staging, d))));
    return { reg, staging, plans };
  }

  it('成功：版本目录换入，索引各记一条，内容与来源一致', () => {
    const { reg, staging, plans } = prepared();
    const hashes = plans.map((p) => p.candidate.hash);
    const r = commitInstall(reg, plans, { source: SOURCE, now: NOW });
    expect(r).toEqual({ ok: true, installed: ['alpha@1.0.0', 'beta@0.2.0'], recorded: [] });
    expect(listSkills(reg).map((s) => `${s.name}@${s.version}`).sort()).toEqual(['alpha@1.0.0', 'beta@0.2.0', 'old@1.0.0']);
    expect(readSources(reg)).toEqual([
      { name: 'alpha', version: '1.0.0', kind: 'local', location: '/src', subpath: 'alpha', hash: hashes[0], installedAt: NOW },
      { name: 'beta', version: '0.2.0', kind: 'local', location: '/src', subpath: 'beta', hash: hashes[1], installedAt: NOW },
    ]);
    expect(readFileSync(join(reg, 'alpha', '1.0.0', 'notes.md'), 'utf8')).toBe('notes alpha');
    rmSync(staging, { recursive: true, force: true });
  });

  it('只换入状态为 new 的计划；内容相同而没有来源记录的补写记录（任务 9.2）', () => {
    const reg = temp();
    skill(reg, 'same/1.0.0', 'same', '1.0.0');
    const staging = stage(reg, (d) => {
      skill(d, 'same', 'same', '1.0.0');
      skill(d, 'fresh', 'fresh', '1.0.0');
    });
    const plans = planInstall(reg, ['same', 'fresh'].map((d) => ok(inspectSkill(staging, d))));
    const r = commitInstall(reg, plans, { source: SOURCE, now: NOW });
    expect(r).toEqual({ ok: true, installed: ['fresh@1.0.0'], recorded: ['same@1.0.0'] });
    expect(readSources(reg).map((s) => s.name)).toEqual(['fresh', 'same']);
    expect(existsSync(join(staging, 'same', 'SKILL.md'))).toBe(true); // 内容相同的不换入
  });

  it('重装同一版本时替换旧的来源记录，不重复', () => {
    const { reg, plans } = prepared();
    commitInstall(reg, plans, { source: SOURCE, now: NOW });
    rmSync(join(reg, 'alpha'), { recursive: true, force: true });
    const staging2 = stagingDir(reg, 4243);
    skill(staging2, 'alpha', 'alpha', '1.0.0');
    const plans2 = planInstall(reg, [ok(inspectSkill(staging2, 'alpha'))]);
    commitInstall(reg, plans2, { source: { kind: 'zip', location: 'a.zip' }, now: '2026-12-12T00:00:00.000Z' });
    const alpha = readSources(reg).filter((s) => s.name === 'alpha');
    expect(alpha).toHaveLength(1);
    expect(alpha[0].kind).toBe('zip');
  });

  // 第 N 次改名抛错（N 从 1 起）
  const failingRename = (n: number, code?: string): FsOps => {
    let calls = 0;
    return {
      ...realFs,
      rename: (from, to) => {
        calls += 1;
        if (calls === n) throw Object.assign(new Error(`injected rename failure ${code ?? ''}`), { code });
        realFs.rename(from, to);
      },
    };
  };

  it.each([1, 2])('第 %i 个技能换入失败：已换入的被撤回，注册表与索引同命令前', (n) => {
    const { reg, staging, plans } = prepared();
    rmSync(staging, { recursive: true, force: true });
    const before = snapshot(reg);
    // 重新准备暂存内容（快照不含暂存目录）
    mkdirSync(staging, { recursive: true });
    skill(staging, 'alpha', 'alpha', '1.0.0');
    skill(staging, 'beta', 'beta', '0.2.0');
    const r = commitInstall(reg, plans, { source: SOURCE, now: NOW, fs: failingRename(n) });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.code).toBe('io');
    rmSync(staging, { recursive: true, force: true });
    expect(snapshot(reg)).toEqual(before);
    expect(existsSync(join(reg, SOURCES_FILE))).toBe(false);
  });

  it('写索引失败：全部撤回', () => {
    const { reg, staging, plans } = prepared();
    const r = commitInstall(reg, plans, {
      source: SOURCE,
      now: NOW,
      writeIndex: () => {
        throw new Error('index write failed');
      },
    });
    expect(r).toMatchObject({ ok: false, code: 'io' });
    rmSync(staging, { recursive: true, force: true });
    expect(Object.keys(snapshot(reg))).toEqual(['old', 'old/1.0.0', 'old/1.0.0/SKILL.md', 'old/1.0.0/notes.md']);
  });

  it.each(['EPERM', 'EBUSY'])('改名报 %s：整体中止，不改为复制', (code) => {
    const { reg, staging, plans } = prepared();
    let copies = 0;
    const fs: FsOps = { ...failingRename(2, code), copyDir: () => void (copies += 1) };
    const r = commitInstall(reg, plans, { source: SOURCE, now: NOW, fs });
    expect(r).toMatchObject({ ok: false, code: 'busy' });
    expect(!r.ok && r.path).toBe(join(reg, 'beta', '0.2.0'));
    expect(copies).toBe(0);
    expect(existsSync(join(reg, 'alpha'))).toBe(false);
    expect(existsSync(join(reg, 'beta'))).toBe(false);
    rmSync(staging, { recursive: true, force: true });
  });

  it('技能名目录原先已存在时，回滚只删本次的版本目录', () => {
    const reg = temp();
    skill(reg, 'alpha/0.9.0', 'alpha', '0.9.0');
    const staging = stage(reg, (d) => {
      skill(d, 'alpha', 'alpha', '1.0.0');
      skill(d, 'beta', 'beta', '0.2.0');
    });
    const plans = planInstall(reg, ['alpha', 'beta'].map((d) => ok(inspectSkill(staging, d))));
    const r = commitInstall(reg, plans, { source: SOURCE, now: NOW, fs: failingRename(2) });
    expect(r.ok).toBe(false);
    expect(readdirSync(join(reg, 'alpha'))).toEqual(['0.9.0']);
  });
});

describe('暂存目录', () => {
  it('名字是 .tmp-install-<pid>-<seq>，同一进程内递增', () => {
    const base = temp();
    const a = stagingDir(base, 77);
    const b = stagingDir(base, 77);
    expect(a).not.toBe(b);
    for (const d of [a, b]) expect(d.slice(base.length + 1)).toMatch(/^\.tmp-install-77-\d+$/);
  });

  it('预览：暂存在注册表之外时，查找、校验、规划都不改注册表', () => {
    const reg = temp();
    const elsewhere = temp();
    skill(reg, 'old/1.0.0', 'old', '1.0.0');
    const before = snapshot(reg);
    const staging = stage(elsewhere, (d) => skill(d, 'demo', 'demo', '1.0.0'));
    const plans = planInstall(reg, findSkillDirs(staging).map((d) => ok(inspectSkill(staging, d))));
    expect(plans[0].status).toBe('new');
    expect(snapshot(reg)).toEqual(before);
  });

  it('只清理早于 1 小时、名字完全匹配的残留', () => {
    const reg = temp();
    const mk = (name: string, ageMinutes: number): void => {
      const d = join(reg, name);
      mkdirSync(d);
      writeFileSync(join(d, 'f'), 'x');
      const t = new Date(Date.now() - ageMinutes * 60 * 1000);
      utimesSync(d, t, t);
    };
    mk('.tmp-install-1-1', 120);
    mk('.tmp-install-2-7', 5);
    mk('.tmp-install-abc', 120);
    mk('.tmp-install-3-1-extra', 120);
    mk('demo', 120);
    expect(cleanStaleStaging(reg, Date.now())).toEqual(['.tmp-install-1-1']);
    expect(readdirSync(reg).sort()).toEqual(['.tmp-install-2-7', '.tmp-install-3-1-extra', '.tmp-install-abc', 'demo']);
    expect(cleanStaleStaging(join(reg, 'missing'), Date.now())).toEqual([]);
  });
});

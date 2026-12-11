// registry-foundation C2 任务 3.1：install 的本地路径与 ZIP 来源（规格 skill-lifecycle）。
// 全部在临时主目录下运行；来源放在主目录之外的另一个临时目录。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashSkillDir } from '../src/crypto.js';
import { readSources } from '../src/registry/sources.js';
import { createClient } from '../src/sdk/index.js';
import { cli, makeCwd } from './_cli.js';
import { badZips, goodZips, skillMd } from './_zip.js';

let base: string;
let home: string;
let cwd: string;
let src: string;
let registry: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sr-install-'));
  home = join(base, 'home');
  mkdirSync(home);
  cwd = makeCwd(base);
  src = join(base, 'sources');
  mkdirSync(src);
  registry = join(home, '.skills-registry');
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const AGENT = ['--agent', 'claude-code'];
const run = (...args: string[]) => cli([...AGENT, ...args], { home, cwd });
const runJson = (...args: string[]) => JSON.parse(cli([...AGENT, '--json', ...args], { home, cwd }).out);

function write(root: string, rel: string, content: string): void {
  const p = join(root, ...rel.split('/'));
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, content);
}
function localSkill(dir: string, name: string, version?: string, extra: Record<string, string> = {}): string {
  const root = join(src, dir);
  write(root, 'SKILL.md', version === undefined ? `---\nname: ${name}\n---\n\n# ${name}\n` : skillMd(name, version));
  write(root, 'notes.md', `notes ${name}\n`);
  for (const [rel, content] of Object.entries(extra)) write(root, rel, content);
  return root;
}
function zipFile(name: string, data: Buffer): string {
  const p = join(src, name);
  writeFileSync(p, data);
  return p;
}
// 整个主目录的快照：相对路径 → 内容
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
  walk(root, '');
  return out;
}
const installed = (): string[] =>
  existsSync(registry)
    ? readdirSync(registry)
        .filter((n) => !n.startsWith('.'))
        .flatMap((n) => readdirSync(join(registry, n)).map((v) => `${n}@${v}`))
        .sort()
    : [];

describe('默认预览', () => {
  it('ZIP 预览列出技能、版本与文件数，主目录零写入', () => {
    const zip = zipFile('demo.zip', goodZips.single());
    const before = snapshot(home);
    const r = run('install', zip);
    expect(r.code).toBe(0);
    expect(r.out).toContain('demo@1.0.0');
    expect(r.out).toContain('2 个文件');
    expect(r.out).toContain('预览模式（未改动）');
    expect(snapshot(home)).toEqual(before);
  });

  it('预览列出可执行脚本并提醒', () => {
    const zip = zipFile('s.zip', goodZips.withScript());
    const r = run('install', zip);
    expect(r.out).toContain('scripts/run.sh');
    expect(r.out).toContain('可执行脚本');
    const data = runJson('install', zip).data;
    expect(data.status).toBe('preview');
    expect(data.skills[0]).toMatchObject({ name: 'demo', version: '1.0.0', state: 'new', scripts: ['scripts/run.sh'] });
  });

  it('不带来源时给出用法', () => {
    expect(run('install').err).toContain('用法: skills install');
  });
});

describe('本地路径与 ZIP', () => {
  it('本地路径：入库到 <名>/<版本>，内容一致，来源记录为 local', () => {
    const dir = localSkill('demo-src', 'demo', '1.0.0');
    const r = run('install', dir, '--apply');
    expect(r.out).toContain('已入库 demo@1.0.0');
    expect(installed()).toEqual(['demo@1.0.0']);
    expect(readFileSync(join(registry, 'demo', '1.0.0', 'notes.md'), 'utf8')).toBe('notes demo\n');
    expect(readSources(registry)).toEqual([
      expect.objectContaining({ name: 'demo', version: '1.0.0', kind: 'local', location: dir, subpath: '' }),
    ]);
    // 版本目录里没有记录文件，lock 用的哈希与来源目录相同
    expect(readdirSync(join(registry, 'demo', '1.0.0')).sort()).toEqual(['SKILL.md', 'notes.md']);
    expect(hashSkillDir(join(registry, 'demo', '1.0.0'))).toBe(hashSkillDir(dir));
    // 执行后注册表里没有暂存目录
    expect(readdirSync(registry).filter((n) => n.startsWith('.tmp-install'))).toEqual([]);
  });

  it('ZIP：入库，来源记录为 zip 与子路径', () => {
    const zip = zipFile('demo.zip', goodZips.single());
    run('install', zip, '--apply');
    expect(installed()).toEqual(['demo@1.0.0']);
    expect(readSources(registry)[0]).toMatchObject({ kind: 'zip', location: zip, subpath: 'demo' });
    expect(readSources(registry)[0].hash).toMatch(/^tree:sha256:[0-9a-f]{64}$/);
  });

  it('相对路径按当前目录解析', () => {
    write(cwd, 'rel-skill/SKILL.md', skillMd('rel', '1.0.0'));
    run('install', 'rel-skill', '--apply');
    expect(installed()).toEqual(['rel@1.0.0']);
    expect(readSources(registry)[0].location).toBe(join(cwd, 'rel-skill'));
  });

  it('技能目录内的嵌套 SKILL.md：只算外层一个技能', () => {
    const zip = zipFile('nested.zip', goodZips.nested());
    run('install', zip, '--apply');
    expect(installed()).toEqual(['outer@1.0.0']);
    expect(existsSync(join(registry, 'outer', '1.0.0', 'inner', 'SKILL.md'))).toBe(true);
  });

  it('.git 目录不入库', () => {
    const dir = localSkill('with-git', 'demo', '1.0.0', { '.git/config': '[core]' });
    run('install', dir, '--apply');
    expect(existsSync(join(registry, 'demo', '1.0.0', '.git'))).toBe(false);
  });

  it('缺省版本为 0.0.0；根目录没有 name 时用来源目录名', () => {
    const dir = join(src, 'plain-skill');
    write(dir, 'SKILL.md', '---\ndescription: x\n---\n');
    run('install', dir, '--apply');
    expect(installed()).toEqual(['plain-skill@0.0.0']);
  });
});

describe('来源含多个技能', () => {
  it('未选择时列出全部，不执行', () => {
    const zip = zipFile('multi.zip', goodZips.multi());
    const r = run('install', zip, '--apply');
    expect(r.out).toContain('alpha@1.0.0');
    expect(r.out).toContain('beta@1.0.0');
    expect(r.out).toContain('--skill');
    expect(installed()).toEqual([]);
    expect(runJson('install', zip, '--apply').data.status).toBe('need-selection');
  });

  it('--skill 只装点名的技能，可重复；--all 装全部', () => {
    const zip = zipFile('multi.zip', goodZips.multi());
    run('install', zip, '--skill', 'beta', '--apply');
    expect(installed()).toEqual(['beta@1.0.0']);
    rmSync(registry, { recursive: true, force: true });
    run('install', zip, '--skill', 'beta', '--skill', 'alpha', '--apply');
    expect(installed()).toEqual(['alpha@1.0.0', 'beta@1.0.0']);
    rmSync(registry, { recursive: true, force: true });
    run('install', '--all', zip, '--apply');
    expect(installed()).toEqual(['alpha@1.0.0', 'beta@1.0.0']);
    expect(readSources(registry).map((s) => s.subpath).sort()).toEqual(['skills/alpha', 'skills/beta']);
  });

  it('点名的技能不在来源里：不执行并报告', () => {
    const zip = zipFile('multi.zip', goodZips.multi());
    const r = run('install', zip, '--skill', 'gamma', '--skill', 'beta', '--apply');
    expect(r.err).toContain('gamma');
    expect(installed()).toEqual([]);
  });
});

describe('校验与已存在的版本', () => {
  it('名字不合法：拒绝并说明，注册表不变', () => {
    const dir = join(src, 'evil');
    write(dir, 'x/SKILL.md', '---\nname: ../evil\nversion: 1.0.0\n---\n');
    const r = run('install', dir, '--apply');
    expect(r.err).toContain('技能名不合法');
    expect(existsSync(registry) ? readdirSync(registry) : []).toEqual([]);
  });

  it('内容相同：已存在，跳过', () => {
    const dir = localSkill('demo-src', 'demo', '1.0.0');
    run('install', dir, '--apply');
    const before = snapshot(registry);
    const r = run('install', dir, '--apply');
    expect(r.out).toContain('已存在，跳过');
    expect(snapshot(registry)).toEqual(before);
  });

  it('内容不同：拒绝并提示用 update，原有版本不变', () => {
    const dir = localSkill('demo-src', 'demo', '1.0.0');
    run('install', dir, '--apply');
    const before = snapshot(registry);
    writeFileSync(join(dir, 'notes.md'), 'changed\n');
    const r = run('install', dir, '--apply');
    expect(r.err).toContain('skills update demo');
    expect(snapshot(registry)).toEqual(before);
    expect(runJson('install', dir, '--apply').data.status).toBe('conflict');
  });
});

describe('来源有问题', () => {
  it('恶意 ZIP：拒绝，主目录不变', () => {
    const zip = zipFile('bad.zip', badZips.dotdotSlash());
    const before = snapshot(home);
    const r = run('install', zip, '--apply');
    expect(r.err).toContain('demo/../../outside.txt');
    expect(snapshot(home)).toEqual(before);
    expect(existsSync(join(base, 'outside.txt'))).toBe(false);
  });

  it('来源不存在、来源里没有技能', () => {
    expect(run('install', join(src, 'nope'), '--apply').err).toContain('来源不存在');
    write(src, 'empty/readme.txt', 'x');
    expect(run('install', join(src, 'empty')).err).toContain('没有找到');
    expect(installed()).toEqual([]);
  });

  it('SDK：相对路径不被接受（入口负责解析）', () => {
    const c = createClient({ agent: 'claude-code', home, env: {} });
    expect(c.registry.install({ source: 'some/relative', apply: false })).toMatchObject({ status: 'source-error' });
  });
});

// registry-foundation C5 任务 6.3：doctor --fix（规格 health-check“--fix 的修复范围”“--fix 先备份视图”“--fix 不删除、不改配置与注册表”）。
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveProjectConfig } from '../src/config.js';
import { createClient } from '../src/sdk/index.js';
import { cli, makeCwd } from './_cli.js';
import { skillMd } from './_zip.js';

let base: string;
let home: string;
let cwd: string;
let registry: string;
let view: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sr-fix-'));
  home = join(base, 'home');
  cwd = makeCwd(base);
  registry = join(home, '.skills-registry');
  view = join(home, '.claude', 'skills');
  plant('alpha', '1.0.0');
  plant('beta', '1.0.0');
  const c = client();
  c.settings.set({ mode: 'strict', link: 'copy' });
  c.scene.add('alpha');
  c.scene.add('beta');
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

function plant(name: string, version: string): string {
  const dir = join(registry, name, version);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), skillMd(name, version));
  return dir;
}
function client(projectRoot?: string) {
  return createClient({ agent: 'claude-code', home, projectRoot, env: {} });
}
const link = (target: string, at: string): void => {
  rmSync(at, { recursive: true, force: true });
  symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir');
};
const run = (...args: string[]) => cli(['--agent', 'claude-code', ...args], { home, cwd });
const states = (c = client()) => Object.fromEntries(c.links.status().entries.map((e) => [e.name, e.state]));
const backups = (): string[] => readdirSync(join(home, '.claude')).filter((n) => n.startsWith('skills.bak.'));
function snapshot(root: string): string[] {
  const out: string[] = [];
  const walk = (abs: string, rel: string): void => {
    for (const name of readdirSync(abs).sort()) {
      const a = join(abs, name);
      const r = rel ? `${rel}/${name}` : name;
      const st = lstatSync(a);
      if (st.isSymbolicLink()) out.push(`${r} -> ${readlinkSync(a)}`);
      else if (st.isDirectory()) {
        out.push(`${r}/`);
        walk(a, r);
      } else out.push(`${r} = ${readFileSync(a, 'utf8')}`);
    }
  };
  walk(root, '');
  return out;
}
function breakBoth(): void {
  link(join(base, 'gone'), join(view, 'alpha'));
  writeFileSync(join(view, 'beta', 'SKILL.md'), 'edited by user');
}

describe('--fix 的修复范围', () => {
  it('重建与刷新：悬空链接按当前策略重建，过期副本重新复制，复查通过', () => {
    breakBoth();
    expect(states()).toEqual({ alpha: 'dangling', beta: 'copy-stale' });
    const r = client().doctor.fix();
    expect(r.fixed.map((f) => [f.name, f.was, f.ok])).toEqual([
      ['alpha', 'dangling', true],
      ['beta', 'copy-stale', true],
    ]);
    expect(states()).toEqual({ alpha: 'copy', beta: 'copy' });
    expect(readFileSync(join(view, 'beta', 'SKILL.md'), 'utf8')).toBe(skillMd('beta'));
    expect(r.after.items.filter((i) => i.id === 'view.dangling' || i.id === 'view.copy-stale')).toEqual([]);
    expect(r.after.summary.error).toBe(0);
  });

  it('链接策略为 auto 时，悬空链接重建为链接', () => {
    client().settings.set({ link: 'auto' });
    link(join(base, 'gone'), join(view, 'alpha'));
    client().doctor.fix();
    expect(states().alpha).toBe('link');
  });

  it('注册表版本不存在：只报告，不修改', () => {
    link(join(base, 'gone'), join(view, 'alpha'));
    rmSync(join(registry, 'alpha'), { recursive: true });
    const before = snapshot(join(home, '.claude'));
    const r = client().doctor.fix();
    expect(r.fixed).toEqual([]);
    expect(r.backups).toEqual([]);
    expect(snapshot(join(home, '.claude'))).toEqual(before);
    expect(r.after.summary.error).toBeGreaterThan(0);
  });

  it('其余问题只报告：不在解析结果里的条目原样保留', () => {
    breakBoth();
    link(join(base, 'gone'), join(view, 'ghost'));
    mkdirSync(join(view, 'stray'));
    writeFileSync(join(view, 'stray', 'SKILL.md'), skillMd('stray'));
    const r = client().doctor.fix();
    expect(r.fixed.map((f) => f.name)).toEqual(['alpha', 'beta']);
    expect(lstatSync(join(view, 'ghost')).isSymbolicLink()).toBe(true);
    expect(readFileSync(join(view, 'stray', 'SKILL.md'), 'utf8')).toBe(skillMd('stray'));
    expect(r.after.items.map((i) => i.id)).toEqual(expect.arrayContaining(['view.scan.dangling', 'view.scan.unmanaged']));
  });

  it('没有可修复的项：不备份、不改动', () => {
    const before = snapshot(home);
    const r = client().doctor.fix();
    expect(r).toMatchObject({ fixed: [], backups: [] });
    expect(snapshot(home)).toEqual(before);
    expect(run('doctor', '--fix').out).toContain('没有可自动修复的项');
  });

  it('项目视图里的过期副本同样处理', () => {
    saveProjectConfig(cwd, { inherit_global: true, scenes: { general: { project: ['beta'] } } });
    const c = client(cwd);
    c.sync.run({});
    const projectView = join(cwd, '.claude', 'skills');
    writeFileSync(join(projectView, 'beta', 'SKILL.md'), 'project edit');
    const r = c.doctor.fix();
    expect(r.fixed).toMatchObject([{ scope: 'project', name: 'beta', was: 'copy-stale', ok: true }]);
    expect(r.backups).toMatchObject([{ scope: 'project', viewDir: projectView }]);
    expect(readFileSync(join(projectView, 'beta', 'SKILL.md'), 'utf8')).toBe(skillMd('beta'));
  });
});

describe('--fix 先备份视图', () => {
  it('覆盖用户改过的副本：结果写明被覆盖的条目与备份位置，从备份可以取回', () => {
    breakBoth();
    const earlier = backups(); // 订阅时的同步留下的备份
    const r = client().doctor.fix();
    expect(r.backups).toHaveLength(1);
    const backup = r.backups[0].backup;
    expect(backups().filter((n) => !earlier.includes(n)).map((n) => join(home, '.claude', n))).toEqual([backup]);
    const beta = r.fixed.find((f) => f.name === 'beta')!;
    expect(beta).toMatchObject({ overwritten: true, backupEntry: join(backup, 'beta') });
    expect(readFileSync(join(backup, 'beta', 'SKILL.md'), 'utf8')).toBe('edited by user');
    expect(r.fixed.find((f) => f.name === 'alpha')).toMatchObject({ overwritten: false });

    client().sync.restore(backup, 'global');
    expect(readFileSync(join(view, 'beta', 'SKILL.md'), 'utf8')).toBe('edited by user');
  });

  it('命令行输出：备份位置、被覆盖的条目、复查结果', () => {
    breakBoth();
    const earlier = backups();
    const out = run('doctor', '--fix').out;
    const backup = join(home, '.claude', backups().filter((n) => !earlier.includes(n))[0]);
    expect(out).toContain(`已备份全局视图 -> ${backup}`);
    expect(out).toMatch(/alpha.*悬空链接已重建/);
    expect(out).toContain(`beta@1.0.0：过期副本已被注册表内容覆盖，原内容在 ${join(backup, 'beta')}`);
    expect(out).toContain('复查:');
    expect(out.split('\n').at(-1)).toMatch(/合计: \d+ 项通过，0 项警告，0 项错误/);
  });

  it('--json：数据与 SDK 的结果结构一致', () => {
    breakBoth();
    const body = JSON.parse(cli(['--agent', 'claude-code', '--json', 'doctor', '--fix'], { home, cwd }).out);
    expect(body.ok).toBe(true);
    expect(body.data.fixed.map((f: { name: string }) => f.name)).toEqual(['alpha', 'beta']);
    expect(body.data.backups).toHaveLength(1);
    expect(body.data.after.summary.error).toBe(0);
  });
});

describe('--fix 不删除、不改配置与注册表', () => {
  it('注册表、配置、来源索引、两个锁文件前后逐字节相同；视图条目一个不少', () => {
    const c = client();
    c.mcp.add({ name: 'search', type: 'stdio', command: 'npx', args: [] });
    c.harness.add('dev', { scene: 'general' });
    c.harness.addMcp('dev', 'search');
    c.harness.use('dev', { dryRun: false });
    writeFileSync(join(registry, '.skills-sources.toml'), 'schema = "1"\n');
    breakBoth();
    link(join(base, 'gone'), join(view, 'ghost'));
    saveProjectConfig(cwd, { inherit_global: true, scenes: { general: { project: [] } } });
    const paths = c.context.paths;
    const files = [paths.configFile, paths.lockFile, paths.harnessLockFile, join(registry, '.skills-sources.toml'), join(cwd, '.skills.toml')];
    for (const f of files) expect(existsSync(f), f).toBe(true);
    const read = () => files.map((f) => readFileSync(f, 'utf8'));
    const before = { files: read(), registry: snapshot(registry), entries: readdirSync(view).sort() };

    run('doctor', '--fix');
    expect(read()).toEqual(before.files);
    expect(snapshot(registry)).toEqual(before.registry);
    expect(readdirSync(view).sort()).toEqual(before.entries);
  });
});

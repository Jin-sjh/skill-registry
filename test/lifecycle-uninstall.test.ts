// registry-foundation C2 任务 3.4：uninstall（规格 skill-lifecycle 的四条卸载要求，design D7）。
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveProjectConfig } from '../src/config.js';
import { hashSkillDir } from '../src/crypto.js';
import { realFs } from '../src/linking/fs-ops.js';
import { LINKS_MANIFEST } from '../src/linking/backup.js';
import { readSources } from '../src/registry/sources.js';
import { buildContext } from '../src/sdk/context.js';
import { createClient } from '../src/sdk/index.js';
import { uninstallSkill } from '../src/service/lifecycle.js';
import { cli, cliAsync, makeCwd } from './_cli.js';
import { skillMd } from './_zip.js';

let base: string;
let home: string;
let cwd: string;
let src: string;
let registry: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sr-uninstall-'));
  home = join(base, 'home');
  mkdirSync(home);
  cwd = makeCwd(base);
  src = join(base, 'sources');
  registry = join(home, '.skills-registry');
  // 当前 Agent 用严格模式：空订阅不选中任何技能（宽松模式另有用例）
  client('claude-code').settings.set({ mode: 'strict' });
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const AGENT = ['--agent', 'claude-code'];
const run = (...args: string[]) => cli([...AGENT, ...args], { home, cwd });
const runJson = (...args: string[]) => JSON.parse(cli([...AGENT, '--json', ...args], { home, cwd }).out).data;
function client(agent: string, projectRoot?: string) {
  return createClient({ agent, home, projectRoot, env: {} });
}

// 经 install 入库，带来源记录
async function install(name: string, version: string): Promise<string> {
  const dir = join(src, `${name}-${version}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), skillMd(name, version));
  writeFileSync(join(dir, 'notes.md'), `notes ${name} ${version}\n`);
  expect((await cliAsync([...AGENT, 'install', dir, '--apply'], { home, cwd })).out).toContain(`已入库 ${name}@${version}`);
  return join(registry, name, version);
}
// 直接放进注册表，没有来源记录
function plant(name: string, dirName: string, version: string): string {
  const dir = join(registry, name, dirName);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), skillMd(name, version));
  return dir;
}
function link(target: string, at: string): void {
  mkdirSync(join(at, '..'), { recursive: true });
  symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir');
}
const isLink = (p: string): boolean => {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};
// 目录结构快照（不跟随链接）
function snapshot(root: string): string[] {
  const out: string[] = [];
  const walk = (abs: string, rel: string): void => {
    for (const name of readdirSync(abs).sort()) {
      const a = join(abs, name);
      const r = rel ? `${rel}/${name}` : name;
      const st = lstatSync(a);
      if (st.isSymbolicLink()) out.push(`${r} -> link`);
      else if (st.isDirectory()) {
        out.push(`${r}/`);
        walk(a, r);
      } else out.push(`${r} = ${readFileSync(a, 'utf8')}`);
    }
  };
  walk(root, '');
  return out;
}
const uninstallBackups = (): string[] => {
  const d = join(registry, '.backups', 'uninstall');
  return existsSync(d) ? readdirSync(d) : [];
};

describe('卸载必须点名版本', () => {
  it('不带名字时给出用法；技能不存在时报告', async () => {
    expect(run('uninstall').err).toContain('用法: skills uninstall');
    expect(run('uninstall', 'nope', '--apply').err).toContain('注册表里没有 nope');
    (await install('demo', '1.0.0'));
    expect(run('uninstall', 'demo@9.9.9').err).toContain('注册表里没有 demo@9.9.9');
    expect(runJson('uninstall', 'demo@9.9.9')).toMatchObject({ status: 'not-found', versions: ['1.0.0'] });
  });

  it('多版本未点名：列出版本，注册表不变', async () => {
    (await install('demo', '1.0.0'));
    (await install('demo', '1.1.0'));
    const before = snapshot(home);
    const r = run('uninstall', 'demo', '--apply');
    expect(r.out).toContain('1.0.0');
    expect(r.out).toContain('1.1.0');
    expect(r.out).toContain('skills uninstall demo@<版本>');
    expect(snapshot(home)).toEqual(before);
    expect(runJson('uninstall', 'demo', '--apply')).toMatchObject({ status: 'need-version', versions: ['1.0.0', '1.1.0'] });
  });

  it('单版本省略版本号：卸载', async () => {
    const dir = (await install('demo', '1.0.0'));
    const r = run('uninstall', 'demo', '--apply');
    expect(r.out).toContain('已卸载 demo@1.0.0');
    expect(existsSync(dir)).toBe(false);
    expect(existsSync(join(registry, 'demo'))).toBe(false);
  });

  it('同一 名@版本 对应多个目录：列出目录，不执行', async () => {
    const a = plant('demo', '1.0.0', '1.0.0');
    const b = plant('demo', 'copy-of-1.0.0', '1.0.0');
    const r = run('uninstall', 'demo@1.0.0', '--apply');
    expect(r.err).toContain(a);
    expect(r.err).toContain(b);
    expect(existsSync(a) && existsSync(b)).toBe(true);
    expect(runJson('uninstall', 'demo@1.0.0', '--apply').status).toBe('ambiguous');
  });

  it('目录名与 frontmatter 版本不同：按扫描到的实际目录卸载', async () => {
    const dir = plant('demo', 'v1', '1.0.0');
    run('uninstall', 'demo@1.0.0', '--apply');
    expect(existsSync(dir)).toBe(false);
    expect(uninstallBackups()).toHaveLength(1);
  });
});

describe('默认预览', () => {
  it('预览列出版本、备份位置、订阅与链接，任何文件都不变', async () => {
    const dir = (await install('demo', '1.0.0'));
    client('claude-code').scene.add('demo@1.0.0');
    const view = join(home, '.claude', 'skills');
    rmSync(join(view, 'demo'), { recursive: true, force: true });
    link(dir, join(view, 'demo'));
    const before = snapshot(home);
    const r = run('uninstall', 'demo');
    expect(r.out).toContain('将卸载 demo@1.0.0');
    expect(r.out).toContain(join(registry, '.backups', 'uninstall'));
    expect(r.out).toContain('claude-code');
    expect(r.out).toContain('general');
    expect(r.out).toContain(join(view, 'demo'));
    expect(r.out).toContain('其他项目的 .skills.toml 无法检查');
    expect(r.out).toContain('--force');
    expect(r.out).toContain('预览模式（未改动）');
    expect(snapshot(home)).toEqual(before);
  });
});

describe('卸载前检查全部 Agent 的订阅', () => {
  it('被另一个 Agent 订阅：拒绝并列出；--force 执行', async () => {
    const dir = (await install('demo', '1.0.0'));
    const codex = client('codex');
    codex.settings.set({ mode: 'strict', link: 'copy' });
    codex.scene.create('work');
    codex.scene.add('demo@1.0.0', { scene: 'work' });
    const before = snapshot(registry);
    const r = run('uninstall', 'demo@1.0.0', '--apply');
    expect(r.err).toContain('codex');
    expect(r.err).toContain('work');
    expect(r.err).toContain('--force');
    expect(snapshot(registry)).toEqual(before);
    // scene-model 任务 7.8：codex 的写入触发迁移，场景 work 成为共享定义，检测到的 claude-code 同样订阅
    expect(runJson('uninstall', 'demo@1.0.0', '--apply')).toMatchObject({
      status: 'subscribed',
      subscribers: [
        { agent: 'claude-code', scope: 'global', scene: 'work' },
        { agent: 'codex', scope: 'global', scene: 'work' },
      ],
    });

    expect(run('uninstall', 'demo@1.0.0', '--apply', '--force').out).toContain('已卸载 demo@1.0.0');
    expect(existsSync(dir)).toBe(false);
  });

  it('当前项目的 .skills.toml 订阅：拒绝', async () => {
    (await install('demo', '1.0.0'));
    saveProjectConfig(cwd, { inherit_global: true, scenes: { general: { project: ['demo@1.0.0'] } } });
    const r = run('uninstall', 'demo', '--apply');
    expect(r.err).toContain(join(cwd, '.skills.toml'));
    expect(runJson('uninstall', 'demo', '--apply').subscribers).toEqual([
      expect.objectContaining({ scope: 'project', scene: 'general' }),
    ]);
  });

  it('宽松模式下的空订阅会选中全部技能，也算订阅', async () => {
    (await install('demo', '1.0.0'));
    client('claude-code').settings.set({ mode: 'lenient' });
    const data = runJson('uninstall', 'demo', '--apply');
    expect(data.status).toBe('subscribed');
    expect(data.subscribers).toEqual([expect.objectContaining({ agent: 'claude-code', scene: 'general', implicit: true })]);
  });

  it('较低的版本没有被选中时可以直接卸载', async () => {
    const old = (await install('demo', '1.0.0'));
    (await install('demo', '1.1.0'));
    client('claude-code').scene.add('demo'); // 选中最高版本 1.1.0
    expect(run('uninstall', 'demo@1.0.0', '--apply').out).toContain('已卸载 demo@1.0.0');
    expect(existsSync(old)).toBe(false);
    expect(existsSync(join(registry, 'demo', '1.1.0'))).toBe(true);
  });
});

describe('卸载时清理指向该版本的链接', () => {
  it('先备份视图，再只删链接本身；副本不动并报告', async () => {
    const dir = (await install('demo', '1.0.0'));
    (await install('keep', '1.0.0'));
    const claudeView = join(home, '.claude', 'skills');
    link(dir, join(claudeView, 'demo'));
    link(join(registry, 'keep', '1.0.0'), join(claudeView, 'keep'));
    // codex 共用注册表，视图里是副本
    client('codex').settings.set({ mode: 'strict' });
    const codexCopy = join(home, '.codex', 'skills', 'demo');
    mkdirSync(codexCopy, { recursive: true });
    writeFileSync(join(codexCopy, 'SKILL.md'), skillMd('demo', '1.0.0'));
    // 项目视图里也有一个链接
    const projectLink = join(cwd, '.claude', 'skills', 'demo');
    link(dir, projectLink);

    const data = runJson('uninstall', 'demo', '--apply');
    expect(data.status).toBe('ok');
    expect(isLink(join(claudeView, 'demo'))).toBe(false);
    expect(existsSync(join(claudeView, 'demo'))).toBe(false);
    expect(isLink(projectLink)).toBe(false);
    expect(isLink(join(claudeView, 'keep'))).toBe(true); // 别的链接不动
    expect(readFileSync(join(codexCopy, 'SKILL.md'), 'utf8')).toBe(skillMd('demo', '1.0.0')); // 副本不动
    expect(data.copies.map((c: { path: string }) => c.path)).toEqual([codexCopy]);
    expect(data.links.map((l: { path: string }) => l.path).sort()).toEqual([join(claudeView, 'demo'), projectLink].sort());

    // 两个视图各有一份备份，清单里记着被删的链接
    expect(data.viewBackups).toHaveLength(2);
    const bak = readdirSync(join(home, '.claude')).find((n) => n.startsWith('skills.bak.'))!;
    const manifest = JSON.parse(readFileSync(join(home, '.claude', bak, LINKS_MANIFEST), 'utf8'));
    expect(manifest.links.map((l: { path: string }) => l.path).sort()).toEqual(['demo', 'keep']);
    // 视图备份出现在 restore 的列表里
    const listed = client('claude-code', cwd).backups.list().filter((b) => b.kind === 'view').map((b) => b.path);
    expect(listed).toEqual(expect.arrayContaining(data.viewBackups));
    // 链接目标的内容没有被删：在卸载备份里
    const backup = join(registry, '.backups', 'uninstall', uninstallBackups()[0]);
    expect(readFileSync(join(backup, 'content', 'notes.md'), 'utf8')).toBe('notes demo 1.0.0\n');
  });
});

describe('卸载前备份', () => {
  it('版本目录整体移入备份，来源记录另存，索引里删除；内容哈希不变', async () => {
    const dir = (await install('demo', '1.0.0'));
    (await install('other', '1.0.0'));
    const hash = hashSkillDir(dir);
    const record = readSources(registry).find((s) => s.name === 'demo')!;
    const data = runJson('uninstall', 'demo', '--apply');
    const names = uninstallBackups();
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(/^demo@1\.0\.0\.\d{4}-\d{2}-\d{2}T[\d-]+Z$/);
    const backup = join(registry, '.backups', 'uninstall', names[0]);
    expect(data.backup).toBe(backup);
    expect(readdirSync(backup).sort()).toEqual(['backup.toml', 'content', 'source.toml']);
    expect(readdirSync(join(backup, 'content')).sort()).toEqual(['SKILL.md', 'notes.md']);
    expect(hashSkillDir(join(backup, 'content'))).toBe(hash);
    expect(readFileSync(join(backup, 'source.toml'), 'utf8')).toContain(record.hash);
    expect(readFileSync(join(backup, 'backup.toml'), 'utf8')).toContain('dir = "demo/1.0.0"');
    expect(readSources(registry).map((s) => s.name)).toEqual(['other']);
    // 备份目录不会被当成技能
    expect(client('claude-code').scene.overview().registry.map((s) => s.name)).toEqual(['other']);
  });

  it('没有来源记录时不写 source.toml', async () => {
    plant('demo', '1.0.0', '1.0.0');
    run('uninstall', 'demo', '--apply');
    const backup = join(registry, '.backups', 'uninstall', uninstallBackups()[0]);
    expect(readdirSync(backup).sort()).toEqual(['backup.toml', 'content']);
  });

  it('改名因目录被占用失败：中止，注册表、索引与视图都不变', async () => {
    const dir = (await install('demo', '1.0.0'));
    link(dir, join(home, '.claude', 'skills', 'demo'));
    const before = snapshot(home);
    const ctx = buildContext({ agent: 'claude-code', home, env: {} });
    const busy = {
      ...realFs,
      rename: () => {
        throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
      },
    };
    const r = uninstallSkill(ctx, { target: 'demo', apply: true }, { fs: busy });
    expect(r).toMatchObject({ status: 'failed', code: 'busy' });
    expect(r.status === 'failed' && r.message).toContain('关闭占用');
    expect(snapshot(home)).toEqual(before);
  });
});

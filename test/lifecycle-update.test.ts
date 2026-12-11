// registry-foundation C3 任务 4.4、4.5：update 的检查与执行（规格 skill-lifecycle“检查更新”“执行更新”，design D6）。
// GitHub 来源的下载指向本机的测试服务，不访问外网。
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashSkillDir } from '../src/crypto.js';
import { realFs } from '../src/linking/fs-ops.js';
import { SOURCES_FILE, readSources } from '../src/registry/sources.js';
import { buildContext } from '../src/sdk/context.js';
import { createClient } from '../src/sdk/index.js';
import { updateSkills } from '../src/service/lifecycle.js';
import { cliAsync, makeCwd } from './_cli.js';
import { startServer } from './_http.js';
import type { Route, TestServer } from './_http.js';
import { buildZip, goodZips, skillMd } from './_zip.js';

let base: string;
let home: string;
let cwd: string;
let src: string;
let registry: string;
let server: TestServer | undefined;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sr-update-'));
  home = join(base, 'home');
  mkdirSync(home);
  cwd = makeCwd(base);
  src = join(base, 'sources');
  registry = join(home, '.skills-registry');
});
afterEach(async () => {
  await server?.close();
  server = undefined;
  rmSync(base, { recursive: true, force: true });
});

const AGENT = ['--agent', 'claude-code'];
const run = (...args: string[]) => cliAsync([...AGENT, ...args], { home, cwd, fetch, githubApi: server?.url });
const runJson = async (...args: string[]) => JSON.parse((await run('--json', ...args)).out);

function writeSource(dir: string, name: string, version: string, notes: string): string {
  const root = join(src, dir);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, 'SKILL.md'), skillMd(name, version));
  writeFileSync(join(root, 'notes.md'), notes);
  return root;
}
async function installLocal(dir: string, name: string, version: string, notes = 'v1\n'): Promise<string> {
  const root = writeSource(dir, name, version, notes);
  expect((await run('install', root, '--apply')).out).toContain(`已入库 ${name}@${version}`);
  return root;
}
function snapshot(root: string): string[] {
  const out: string[] = [];
  const walk = (abs: string, rel: string): void => {
    for (const name of readdirSync(abs).sort()) {
      const a = join(abs, name);
      const r = rel ? `${rel}/${name}` : name;
      if (lstatSync(a).isDirectory()) {
        out.push(`${r}/`);
        walk(a, r);
      } else out.push(`${r} = ${readFileSync(a, 'utf8')}`);
    }
  };
  walk(root, '');
  return out;
}
const repoZip = (version: string, notes: string): Buffer =>
  buildZip([
    { name: 'owner-repo-sha/skills/demo/SKILL.md', data: skillMd('demo', version) },
    { name: 'owner-repo-sha/skills/demo/notes.md', data: notes },
  ]);
const updateBackups = (): string[] => {
  const d = join(registry, '.backups', 'update');
  return existsSync(d) ? readdirSync(d) : [];
};
type Entry = { name: string; version: string; state: string; newVersion?: string; reason?: string };
const entryOf = (data: { entries: Entry[] }, name: string): Entry => data.entries.find((e) => e.name === name)!;

describe('检查更新', () => {
  it('本地来源：无变化、同版本内容变化、新版本；检查不改任何文件', async () => {
    const same = await installLocal('same-src', 'same', '1.0.0');
    const changed = await installLocal('changed-src', 'changed', '1.0.0');
    const bumped = await installLocal('bumped-src', 'bumped', '1.0.0');
    void same;
    writeFileSync(join(changed, 'notes.md'), 'v1 edited\n');
    writeFileSync(join(changed, 'run.sh'), '#!/bin/sh\n');
    writeFileSync(join(bumped, 'SKILL.md'), skillMd('bumped', '1.1.0'));

    const before = snapshot(home);
    const r = await run('update');
    expect(r.out).toMatch(/same@1\.0\.0\s+无变化/);
    expect(r.out).toMatch(/changed@1\.0\.0\s+有更新（同版本内容变化）/);
    expect(r.out).toMatch(/bumped@1\.0\.0\s+有新版本 1\.1\.0/);
    expect(r.out).toContain('run.sh'); // 预览列出可执行脚本
    expect(r.out).toContain('skills update <名> --apply');
    expect(snapshot(home)).toEqual(before);

    const data = (await runJson('update')).data;
    expect(data.status).toBe('checked');
    expect(entryOf(data, 'changed')).toMatchObject({ state: 'changed', version: '1.0.0' });
    expect(entryOf(data, 'bumped')).toMatchObject({ state: 'new-version', newVersion: '1.1.0' });
    expect(snapshot(home)).toEqual(before);
  });

  it('来源未记录、import 来源、ZIP 来源', async () => {
    // 旧的、没有来源记录的版本
    mkdirSync(join(registry, 'legacy', '1.0.0'), { recursive: true });
    writeFileSync(join(registry, 'legacy', '1.0.0', 'SKILL.md'), skillMd('legacy', '1.0.0'));
    // ZIP 来源
    const zip = join(base, 'demo.zip');
    writeFileSync(zip, goodZips.single());
    await run('install', zip, '--apply');
    // import 来源
    mkdirSync(join(home, '.claude', 'skills', 'viewed'), { recursive: true });
    writeFileSync(join(home, '.claude', 'skills', 'viewed', 'SKILL.md'), skillMd('viewed', '1.0.0'));
    createClient({ agent: 'claude-code', home, env: {} }).registry.import({ apply: true });

    const r = await run('update');
    expect(r.out).toMatch(/legacy@1\.0\.0\s+来源未记录，请重新 install/);
    expect(r.out).toMatch(/viewed@1\.0\.0\s+来源未记录，请重新 install/);
    expect(r.out).toMatch(/demo@1\.0\.0\s+ZIP 来源请重新 install/);
  });

  it('来源不可达：本地目录被删、GitHub 仓库 404；任何文件都不变', async () => {
    const gone = await installLocal('gone-src', 'gone', '1.0.0');
    const routes: Record<string, Route> = { '/repos/owner/repo/zipball/main': { kind: 'body', body: repoZip('1.0.0', 'v1\n') } };
    server = await startServer(routes);
    await run('install', 'github:owner/repo/skills/demo@main', '--apply');
    rmSync(gone, { recursive: true });
    delete routes['/repos/owner/repo/zipball/main'];

    const before = snapshot(home);
    const data = (await runJson('update')).data;
    expect(entryOf(data, 'gone')).toMatchObject({ state: 'unreachable' });
    expect(entryOf(data, 'demo')).toMatchObject({ state: 'unreachable' });
    expect(entryOf(data, 'demo').reason).toContain('404');
    expect((await run('update')).out).toMatch(/gone@1\.0\.0\s+来源不可达/);
    expect(snapshot(home)).toEqual(before);
  });

  it('GitHub 来源：按记录的 ref 与子路径重新下载比较', async () => {
    const routes: Record<string, Route> = { '/repos/owner/repo/zipball/main': { kind: 'body', body: repoZip('1.0.0', 'v1\n') } };
    server = await startServer(routes);
    await run('install', 'github:owner/repo/skills/demo@main', '--apply');
    expect(entryOf((await runJson('update')).data, 'demo').state).toBe('unchanged');
    routes['/repos/owner/repo/zipball/main'] = { kind: 'body', body: repoZip('1.0.0', 'v1 changed upstream\n') };
    expect(entryOf((await runJson('update')).data, 'demo').state).toBe('changed');
    routes['/repos/owner/repo/zipball/main'] = { kind: 'body', body: repoZip('2.0.0', 'v2\n') };
    expect(entryOf((await runJson('update', 'demo')).data, 'demo')).toMatchObject({ state: 'new-version', newVersion: '2.0.0' });
  });

  it('同一来源装过多个版本：每个来源只取最新安装的一条比较', async () => {
    const root = await installLocal('demo-src', 'demo', '1.0.0');
    writeFileSync(join(root, 'SKILL.md'), skillMd('demo', '1.1.0'));
    await run('update', 'demo', '--apply');
    expect(existsSync(join(registry, 'demo', '1.1.0'))).toBe(true);
    const data = (await runJson('update')).data;
    expect(data.entries.filter((e: Entry) => e.name === 'demo')).toEqual([
      expect.objectContaining({ version: '1.1.0', state: 'unchanged' }),
    ]);
  });

  it('点名的技能不在注册表里', async () => {
    expect((await run('update', 'nope')).err).toContain('注册表里没有 nope');
  });

  it('来源索引损坏：--json 输出 REGISTRY_INDEX_CORRUPT，退出码 1', async () => {
    await installLocal('demo-src', 'demo', '1.0.0');
    writeFileSync(join(registry, SOURCES_FILE), 'this is = not [valid toml');
    const r = await run('--json', 'update');
    expect(r.code).toBe(1);
    expect(JSON.parse(r.out)).toMatchObject({ ok: false, error: { code: 'REGISTRY_INDEX_CORRUPT' } });
  });
});

describe('执行更新', () => {
  it('不点名带 --apply：拒绝并提示逐个点名', async () => {
    const root = await installLocal('demo-src', 'demo', '1.0.0');
    writeFileSync(join(root, 'notes.md'), 'edited\n');
    const before = snapshot(home);
    const r = await run('update', '--apply');
    expect(r.err).toContain('skills update <名> --apply');
    expect(snapshot(home)).toEqual(before);
    expect((await runJson('update', '--apply')).data.status).toBe('need-name');
  });

  it('新版本并存：旧版本保留，新版本有自己的来源记录', async () => {
    const root = await installLocal('demo-src', 'demo', '1.0.0');
    writeFileSync(join(root, 'SKILL.md'), skillMd('demo', '1.1.0'));
    writeFileSync(join(root, 'notes.md'), 'v1.1\n');
    const r = await run('update', 'demo', '--apply');
    expect(r.out).toContain('已入库新版本 demo@1.1.0');
    expect(readFileSync(join(registry, 'demo', '1.0.0', 'notes.md'), 'utf8')).toBe('v1\n');
    expect(readFileSync(join(registry, 'demo', '1.1.0', 'notes.md'), 'utf8')).toBe('v1.1\n');
    expect(readSources(registry).map((s) => `${s.name}@${s.version}:${s.kind}`).sort()).toEqual(['demo@1.0.0:local', 'demo@1.1.0:local']);
    expect(updateBackups()).toEqual([]);
    expect(readdirSync(registry).filter((n) => n.startsWith('.tmp-install'))).toEqual([]);
  });

  it('同版本替换：注册表里是新内容，旧内容与旧来源记录进更新备份', async () => {
    const root = await installLocal('demo-src', 'demo', '1.0.0');
    const dir = join(registry, 'demo', '1.0.0');
    const oldHash = hashSkillDir(dir);
    const oldRecord = readSources(registry)[0];
    writeFileSync(join(root, 'notes.md'), 'v1 edited\n');

    const r = await run('update', 'demo', '--apply');
    expect(r.out).toContain('已更新 demo@1.0.0');
    expect(readFileSync(join(dir, 'notes.md'), 'utf8')).toBe('v1 edited\n');
    const names = updateBackups();
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(/^demo@1\.0\.0\.\d{4}-\d{2}-\d{2}T[\d-]+Z$/);
    const backup = join(registry, '.backups', 'update', names[0]);
    expect(readdirSync(backup).sort()).toEqual(['backup.toml', 'content', 'source.toml']);
    expect(hashSkillDir(join(backup, 'content'))).toBe(oldHash);
    expect(readFileSync(join(backup, 'source.toml'), 'utf8')).toContain(oldRecord.hash);
    const now = readSources(registry);
    expect(now).toHaveLength(1);
    expect(now[0].hash).not.toBe(oldRecord.hash);
    expect(now[0]).toMatchObject({ kind: 'local', location: root, subpath: '' });
    // 再检查一次：无变化
    expect(entryOf((await runJson('update')).data, 'demo').state).toBe('unchanged');
    expect(readdirSync(registry).filter((n) => n.startsWith('.tmp-install'))).toEqual([]);
  });

  it('GitHub 来源的同版本替换', async () => {
    const routes: Record<string, Route> = { '/repos/owner/repo/zipball/main': { kind: 'body', body: repoZip('1.0.0', 'v1\n') } };
    server = await startServer(routes);
    await run('install', 'github:owner/repo/skills/demo@main', '--apply');
    routes['/repos/owner/repo/zipball/main'] = { kind: 'body', body: repoZip('1.0.0', 'upstream\n') };
    await run('update', 'demo', '--apply');
    expect(readFileSync(join(registry, 'demo', '1.0.0', 'notes.md'), 'utf8')).toBe('upstream\n');
    expect(readSources(registry)[0]).toMatchObject({ kind: 'github', location: 'owner/repo', ref: 'main', subpath: 'skills/demo' });
  });

  it('无变化时执行：什么都不改', async () => {
    await installLocal('demo-src', 'demo', '1.0.0');
    const before = snapshot(home);
    const r = await run('update', 'demo', '--apply');
    expect(r.out).toMatch(/demo@1\.0\.0\s+无变化/);
    expect(snapshot(home)).toEqual(before);
  });

  it('新内容换入时出错：旧目录回到原位，内容、索引与备份目录都与更新前相同', async () => {
    const root = await installLocal('demo-src', 'demo', '1.0.0');
    writeFileSync(join(root, 'notes.md'), 'v1 edited\n');
    const before = snapshot(home);
    const ctx = buildContext({ agent: 'claude-code', home, env: {} });
    let renames = 0;
    const failing = {
      ...realFs,
      rename: (from: string, to: string) => {
        renames += 1;
        if (renames === 2) throw Object.assign(new Error('EBUSY: resource busy or locked, rename'), { code: 'EBUSY' });
        realFs.rename(from, to);
      },
    };
    const r = await updateSkills(ctx, { name: 'demo', apply: true }, { fs: failing });
    expect(r).toMatchObject({ status: 'failed', code: 'busy' });
    expect(renames).toBeGreaterThanOrEqual(3); // 第三次是把旧目录移回
    expect(snapshot(home)).toEqual(before);
  });

  it('旧目录移走时就失败：什么都没动', async () => {
    const root = await installLocal('demo-src', 'demo', '1.0.0');
    writeFileSync(join(root, 'notes.md'), 'v1 edited\n');
    const before = snapshot(home);
    const ctx = buildContext({ agent: 'claude-code', home, env: {} });
    const failing = {
      ...realFs,
      rename: () => {
        throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
      },
    };
    const r = await updateSkills(ctx, { name: 'demo', apply: true }, { fs: failing });
    expect(r).toMatchObject({ status: 'failed', code: 'busy' });
    expect(snapshot(home)).toEqual(before);
  });
});

// 阶段 5 审查：新版本的目标目录已被占用（目录名是新版本号，SKILL.md 写的却是旧版本，例如早期 init 留下的不一致）。
// 以前什么都没装却报告 installed-new；现在报告失败并说明，注册表与索引不变。
describe('新版本的目标目录已存在但版本不一致', () => {
  it('update --apply：失败并说明，注册表不变，不报告已安装', async () => {
    await installLocal('demo-src', 'demo', '1.0.0');
    renameSync(join(registry, 'demo', '1.0.0'), join(registry, 'demo', '1.2.0'));
    writeSource('demo-src', 'demo', '1.2.0', 'v2\n');
    const before = snapshot(registry);
    const data = (await runJson('update', 'demo', '--apply')).data;
    expect(data.status).toBe('failed');
    expect(data.applied).toEqual([]);
    expect(data.message).toContain(join(registry, 'demo', '1.2.0'));
    expect(snapshot(registry)).toEqual(before);
  });
});

// 任务 9.1：update 只检查时不清理一小时前的安装暂存残留。
describe('update 只检查时不清理暂存残留', () => {
  it('残留仍在，注册表不变', async () => {
    await installLocal('demo-src', 'demo', '1.0.0');
    const dir = join(registry, '.tmp-install-99999-1');
    mkdirSync(dir);
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    utimesSync(dir, old, old);
    const before = snapshot(registry);
    expect((await runJson('update')).data.status).toBe('checked');
    expect(existsSync(dir)).toBe(true);
    expect(snapshot(registry)).toEqual(before);
  });
});

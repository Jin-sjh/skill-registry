// registry-foundation C2 任务 3.1：install 的本地路径与 ZIP 来源（规格 skill-lifecycle）。
// 全部在临时主目录下运行；来源放在主目录之外的另一个临时目录。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashSkillDir } from '../src/crypto.js';
import { readSources } from '../src/registry/sources.js';
import { createClient } from '../src/sdk/index.js';
import { cliAsync, makeCwd } from './_cli.js';
import { startServer } from './_http.js';
import type { TestServer } from './_http.js';
import { badZips, buildZip, goodZips, skillMd } from './_zip.js';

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
const run = (...args: string[]) => cliAsync([...AGENT, ...args], { home, cwd });
const runJson = async (...args: string[]) => JSON.parse((await cliAsync([...AGENT, '--json', ...args], { home, cwd })).out);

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
  it('ZIP 预览列出技能、版本与文件数，主目录零写入', async () => {
    const zip = zipFile('demo.zip', goodZips.single());
    const before = snapshot(home);
    const r = (await run('install', zip));
    expect(r.code).toBe(0);
    expect(r.out).toContain('demo@1.0.0');
    expect(r.out).toContain('2 个文件');
    expect(r.out).toContain('预览模式（未改动）');
    expect(snapshot(home)).toEqual(before);
  });

  it('预览列出可执行脚本并提醒', async () => {
    const zip = zipFile('s.zip', goodZips.withScript());
    const r = (await run('install', zip));
    expect(r.out).toContain('scripts/run.sh');
    expect(r.out).toContain('可执行脚本');
    const data = (await runJson('install', zip)).data;
    expect(data.status).toBe('preview');
    expect(data.skills[0]).toMatchObject({ name: 'demo', version: '1.0.0', state: 'new', scripts: ['scripts/run.sh'] });
  });

  it('不带来源时给出用法', async () => {
    expect((await run('install')).err).toContain('用法: skills install');
  });
});

describe('本地路径与 ZIP', () => {
  it('本地路径：入库到 <名>/<版本>，内容一致，来源记录为 local', async () => {
    const dir = localSkill('demo-src', 'demo', '1.0.0');
    const r = (await run('install', dir, '--apply'));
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

  it('ZIP：入库，来源记录为 zip 与子路径', async () => {
    const zip = zipFile('demo.zip', goodZips.single());
    (await run('install', zip, '--apply'));
    expect(installed()).toEqual(['demo@1.0.0']);
    expect(readSources(registry)[0]).toMatchObject({ kind: 'zip', location: zip, subpath: 'demo' });
    expect(readSources(registry)[0].hash).toMatch(/^tree:sha256:[0-9a-f]{64}$/);
  });

  it('相对路径按当前目录解析', async () => {
    write(cwd, 'rel-skill/SKILL.md', skillMd('rel', '1.0.0'));
    (await run('install', 'rel-skill', '--apply'));
    expect(installed()).toEqual(['rel@1.0.0']);
    expect(readSources(registry)[0].location).toBe(join(cwd, 'rel-skill'));
  });

  it('技能目录内的嵌套 SKILL.md：只算外层一个技能', async () => {
    const zip = zipFile('nested.zip', goodZips.nested());
    (await run('install', zip, '--apply'));
    expect(installed()).toEqual(['outer@1.0.0']);
    expect(existsSync(join(registry, 'outer', '1.0.0', 'inner', 'SKILL.md'))).toBe(true);
  });

  it('.git 目录不入库', async () => {
    const dir = localSkill('with-git', 'demo', '1.0.0', { '.git/config': '[core]' });
    (await run('install', dir, '--apply'));
    expect(existsSync(join(registry, 'demo', '1.0.0', '.git'))).toBe(false);
  });

  it('缺省版本为 0.0.0；根目录没有 name 时用来源目录名', async () => {
    const dir = join(src, 'plain-skill');
    write(dir, 'SKILL.md', '---\ndescription: x\n---\n');
    (await run('install', dir, '--apply'));
    expect(installed()).toEqual(['plain-skill@0.0.0']);
  });
});

describe('来源含多个技能', () => {
  it('未选择时列出全部，不执行', async () => {
    const zip = zipFile('multi.zip', goodZips.multi());
    const r = (await run('install', zip, '--apply'));
    expect(r.out).toContain('alpha@1.0.0');
    expect(r.out).toContain('beta@1.0.0');
    expect(r.out).toContain('--skill');
    expect(installed()).toEqual([]);
    expect((await runJson('install', zip, '--apply')).data.status).toBe('need-selection');
  });

  it('--skill 只装点名的技能，可重复；--all 装全部', async () => {
    const zip = zipFile('multi.zip', goodZips.multi());
    (await run('install', zip, '--skill', 'beta', '--apply'));
    expect(installed()).toEqual(['beta@1.0.0']);
    rmSync(registry, { recursive: true, force: true });
    (await run('install', zip, '--skill', 'beta', '--skill', 'alpha', '--apply'));
    expect(installed()).toEqual(['alpha@1.0.0', 'beta@1.0.0']);
    rmSync(registry, { recursive: true, force: true });
    (await run('install', '--all', zip, '--apply'));
    expect(installed()).toEqual(['alpha@1.0.0', 'beta@1.0.0']);
    expect(readSources(registry).map((s) => s.subpath).sort()).toEqual(['skills/alpha', 'skills/beta']);
  });

  it('点名的技能不在来源里：不执行并报告', async () => {
    const zip = zipFile('multi.zip', goodZips.multi());
    const r = (await run('install', zip, '--skill', 'gamma', '--skill', 'beta', '--apply'));
    expect(r.err).toContain('gamma');
    expect(installed()).toEqual([]);
  });
});

describe('校验与已存在的版本', () => {
  it('名字不合法：拒绝并说明，注册表不变', async () => {
    const dir = join(src, 'evil');
    write(dir, 'x/SKILL.md', '---\nname: ../evil\nversion: 1.0.0\n---\n');
    const r = (await run('install', dir, '--apply'));
    expect(r.err).toContain('技能名不合法');
    expect(existsSync(registry) ? readdirSync(registry) : []).toEqual([]);
  });

  it('内容相同：已存在，跳过', async () => {
    const dir = localSkill('demo-src', 'demo', '1.0.0');
    (await run('install', dir, '--apply'));
    const before = snapshot(registry);
    const r = (await run('install', dir, '--apply'));
    expect(r.out).toContain('已存在，跳过');
    expect(snapshot(registry)).toEqual(before);
  });

  it('内容不同：拒绝并提示用 update，原有版本不变', async () => {
    const dir = localSkill('demo-src', 'demo', '1.0.0');
    (await run('install', dir, '--apply'));
    const before = snapshot(registry);
    writeFileSync(join(dir, 'notes.md'), 'changed\n');
    const r = (await run('install', dir, '--apply'));
    expect(r.err).toContain('skills update demo');
    expect(snapshot(registry)).toEqual(before);
    expect((await runJson('install', dir, '--apply')).data.status).toBe('conflict');
  });
});

describe('来源有问题', () => {
  it('恶意 ZIP：拒绝，主目录不变', async () => {
    const zip = zipFile('bad.zip', badZips.dotdotSlash());
    const before = snapshot(home);
    const r = (await run('install', zip, '--apply'));
    expect(r.err).toContain('demo/../../outside.txt');
    expect(snapshot(home)).toEqual(before);
    expect(existsSync(join(base, 'outside.txt'))).toBe(false);
  });

  it('来源不存在、来源里没有技能', async () => {
    expect((await run('install', join(src, 'nope'), '--apply')).err).toContain('来源不存在');
    write(src, 'empty/readme.txt', 'x');
    expect((await run('install', join(src, 'empty'))).err).toContain('没有找到');
    expect(installed()).toEqual([]);
  });

  it('SDK：相对路径不被接受（入口负责解析）', async () => {
    const c = createClient({ agent: 'claude-code', home, env: {} });
    expect(await c.registry.install({ source: 'some/relative', apply: false })).toMatchObject({ status: 'source-error' });
  });
});

// ---- C3 任务 4.3：GitHub 与 ZIP 地址（下载指向本机的测试服务，不访问外网）----
describe('GitHub 仓库与 ZIP 地址', () => {
  let server: TestServer | undefined;
  afterEach(async () => {
    await server?.close();
    server = undefined;
  });
  const remote = (...args: string[]) => cliAsync([...AGENT, ...args], { home, cwd, fetch, githubApi: server!.url });

  it('GitHub 仓库的子路径：只有该子路径下的技能入库，来源记录含 ref 与子路径', async () => {
    server = await startServer({
      '/repos/owner/repo/zipball/main': {
        kind: 'body',
        body: buildZip([
          { name: 'owner-repo-abc123/README.md', data: '# repo\n' },
          { name: 'owner-repo-abc123/skills/demo/SKILL.md', data: skillMd('demo', '1.0.0') },
          { name: 'owner-repo-abc123/skills/demo/notes.md', data: 'n\n' },
          { name: 'owner-repo-abc123/skills/other/SKILL.md', data: skillMd('other', '1.0.0') },
        ]),
      },
    });
    const r = await remote('install', 'github:owner/repo/skills/demo@main', '--apply');
    expect(r.out).toContain('已入库 demo@1.0.0');
    expect(r.out).toContain('GitHub');
    expect(installed()).toEqual(['demo@1.0.0']);
    expect(server.requests).toEqual(['/repos/owner/repo/zipball/main']);
    expect(readSources(registry)).toEqual([
      expect.objectContaining({ name: 'demo', kind: 'github', location: 'owner/repo', ref: 'main', subpath: 'skills/demo' }),
    ]);
    expect(readdirSync(join(registry, 'demo', '1.0.0')).sort()).toEqual(['SKILL.md', 'notes.md']);
  });

  it('未指定 ref：请求不带 ref（取默认分支），来源记录没有 ref；仓库里多个技能时须点名', async () => {
    server = await startServer({ '/repos/owner/repo/zipball': { kind: 'body', body: goodZips.github('repo', 'main') } });
    await remote('install', 'github:owner/repo', '--apply');
    expect(installed()).toEqual(['demo@1.0.0']);
    const rec = readSources(registry)[0];
    expect(rec).toMatchObject({ kind: 'github', location: 'owner/repo', subpath: 'skills/demo' });
    expect(rec.ref).toBeUndefined();
  });

  it('https://github.com 写法的预览：列出技能，主目录零写入', async () => {
    server = await startServer({ '/repos/owner/repo/zipball/main': { kind: 'body', body: goodZips.github('repo', 'main') } });
    const before = snapshot(home);
    const r = await remote('install', 'https://github.com/owner/repo/tree/main/skills/demo');
    expect(r.out).toContain('(待入库) demo@1.0.0');
    expect(r.out).toContain('预览模式（未改动）');
    expect(snapshot(home)).toEqual(before);
  });

  it('仓库不存在、子路径不存在：来源不可达，主目录不变', async () => {
    server = await startServer({ '/repos/owner/repo/zipball': { kind: 'body', body: goodZips.github('repo', 'main') } });
    const before = snapshot(home);
    const a = await remote('install', 'github:owner/nope', '--apply');
    expect(a.err).toContain('来源不可达');
    expect(a.err).toContain('404');
    const b = await remote('install', 'github:owner/repo/no/such/dir', '--apply');
    expect(b.err).toContain('来源不可达');
    expect(b.err).toContain('no/such/dir');
    expect(snapshot(home)).toEqual(before);
  });

  it('写法不合法：不发请求', async () => {
    server = await startServer({});
    const r = await remote('install', 'github:owner', '--apply');
    expect(r.err).toContain('写法不合法');
    expect(server.requests).toEqual([]);
  });

  it('ZIP 地址：下载后与本地 ZIP 同样处理，来源记录为 zip 与该地址', async () => {
    server = await startServer({ '/dl/pack.zip': { kind: 'body', body: goodZips.single() } });
    const url = `${server.url}/dl/pack.zip`;
    await remote('install', url, '--apply');
    expect(installed()).toEqual(['demo@1.0.0']);
    expect(readSources(registry)[0]).toMatchObject({ kind: 'zip', location: url, subpath: 'demo' });
  });

  it('恶意的仓库包同样被拒绝', async () => {
    server = await startServer({ '/repos/owner/repo/zipball': { kind: 'body', body: badZips.dotdotSlash() } });
    const before = snapshot(home);
    const r = await remote('install', 'github:owner/repo', '--apply');
    expect(r.err).toContain('ZIP 无法安装');
    expect(snapshot(home)).toEqual(before);
  });
});

// registry-foundation 阶段 5 审查：来源索引损坏时 install --apply 与 update 一样抛出 REGISTRY_INDEX_CORRUPT，换入的版本被撤回。
describe('来源索引损坏', () => {
  it('install --apply：--json 输出 REGISTRY_INDEX_CORRUPT，退出码 1，注册表不留新版本', async () => {
    await run('install', localSkill('a', 'alpha', '1.0.0'), '--apply');
    writeFileSync(join(registry, '.skills-sources.toml'), 'this is = not [valid toml');
    const before = snapshot(registry);
    const r = await cliAsync([...AGENT, '--json', 'install', localSkill('b', 'beta', '1.0.0'), '--apply'], { home, cwd });
    expect(r.code).toBe(1);
    expect(JSON.parse(r.out)).toMatchObject({ ok: false, error: { code: 'REGISTRY_INDEX_CORRUPT' } });
    expect(snapshot(registry)).toEqual(before);
  });
});

// 任务 9.1：预览不清理一小时前的安装暂存残留（D1 零写入）；带 --apply 时才清理。
describe('安装暂存残留只在 --apply 时清理', () => {
  function staleStaging(): string {
    const dir = join(registry, '.tmp-install-99999-1');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'leftover.txt'), 'x');
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    utimesSync(dir, old, old);
    return dir;
  }
  it('预览：残留仍在，注册表不变', async () => {
    await run('install', localSkill('a', 'alpha', '1.0.0'), '--apply');
    const dir = staleStaging();
    const before = snapshot(registry);
    await run('install', localSkill('b', 'beta', '1.0.0'));
    expect(existsSync(dir)).toBe(true);
    expect(snapshot(registry)).toEqual(before);
  });
  it('--apply：清理两小时前的残留', async () => {
    await run('install', localSkill('a', 'alpha', '1.0.0'), '--apply');
    const dir = staleStaging();
    await run('install', localSkill('b', 'beta', '1.0.0'), '--apply');
    expect(existsSync(dir)).toBe(false);
  });
});

// 任务 9.2：内容相同但来源记录缺失或不同时，install --apply 不换入，但把来源记录改为本次来源，之后 update 能跟踪。
describe('内容相同、来源不同：补写来源记录', () => {
  it('先 import 再从内容相同的本地目录 install：目录不变，记录改为本地来源，update 不再显示来源未记录', async () => {
    const dir = localSkill('demo-src', 'demo', '1.0.0');
    const view = join(home, '.claude', 'skills', 'demo');
    mkdirSync(view, { recursive: true });
    for (const f of ['SKILL.md', 'notes.md']) writeFileSync(join(view, f), readFileSync(join(dir, f)));
    await run('import', '--apply');
    expect(readSources(registry).find((r) => r.name === 'demo')?.kind).toBe('import');
    const hash = hashSkillDir(join(registry, 'demo', '1.0.0'));

    const r = await run('install', dir, '--apply');
    expect(r.out).toContain('demo@1.0.0 已存在，跳过；来源记录改为本次来源');
    expect(hashSkillDir(join(registry, 'demo', '1.0.0'))).toBe(hash);
    expect(readSources(registry).filter((x) => x.name === 'demo')).toMatchObject([{ kind: 'local', location: dir, version: '1.0.0' }]);
    const data = await runJson('install', dir, '--apply');
    expect(data.data.recorded).toEqual([]); // 同一来源再装一次：不再改记录
    const entry = (await runJson('update')).data.entries.find((e: { name: string }) => e.name === 'demo');
    expect(entry.state).toBe('unchanged');
  });

  it('没有任何来源记录的同内容版本：补写记录；预览不写', async () => {
    const dir = localSkill('demo-src', 'demo', '1.0.0');
    await run('install', dir, '--apply');
    writeFileSync(join(registry, '.skills-sources.toml'), 'schema = "1"\n');
    const before = snapshot(registry);
    await run('install', dir);
    expect(snapshot(registry)).toEqual(before);
    expect((await runJson('install', dir, '--apply')).data.recorded).toEqual(['demo@1.0.0']);
    expect(readSources(registry)).toMatchObject([{ name: 'demo', kind: 'local', location: dir }]);
  });
});

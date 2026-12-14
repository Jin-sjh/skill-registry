// registry-foundation C5 任务 6.1、6.2：健康检查（规格 health-check，除 --fix 之外的全部要求）。
import { cli as sceneCli } from './_cli.js';
import { buildFixture as sceneFixture, sandboxEnv as sceneEnv } from './fixtures/scene-legacy/build.js';
import { readWorkbench as sceneReadWb, updateWorkbench as sceneUpdateWb, workbenchPath as sceneWbPath } from '../src/scenes/store.js';
import { existsSync as sceneExists, statSync as sceneStat } from 'node:fs';
import { relative as sceneRel, dirname as sceneDirname } from 'node:path';
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveProjectConfig } from '../src/config.js';
import { readHarnessLock } from '../src/lock.js';
import { createClient } from '../src/sdk/index.js';
import { cli, makeCwd } from './_cli.js';
import { skillMd } from './_zip.js';

let base: string;
let home: string;
let cwd: string;
let registry: string;
let view: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sr-health-'));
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

function plant(name: string, version: string, body = ''): string {
  const dir = join(registry, name, version);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), skillMd(name, version) + body);
  return dir;
}
function client(agent = 'claude-code', projectRoot?: string) {
  return createClient({ agent, home, projectRoot, env: {} });
}
const link = (target: string, at: string): void => {
  rmSync(at, { recursive: true, force: true });
  symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir');
};
const AGENT = ['--agent', 'claude-code'];
const run = (...args: string[]) => cli([...AGENT, ...args], { home, cwd });
const ids = (r: { items: Array<{ id: string; level: string }> }, level?: string) =>
  r.items.filter((i) => !level || i.level === level).map((i) => i.id);
const item = (r: { items: Array<{ id: string; name?: string }> }, id: string, name?: string) =>
  r.items.find((i) => i.id === id && (name === undefined || i.name === name));
// 目录快照：文件内容与链接指向都计入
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

describe('配置与目录检查', () => {
  it('一切正常：没有警告与错误', () => {
    const r = client().doctor.check();
    expect(ids(r, 'error')).toEqual([]);
    expect(ids(r, 'warn')).toEqual([]);
    expect(ids(r, 'ok')).toEqual(expect.arrayContaining(['config.global', 'registry.sources', 'harness.lock', 'agent.dir', 'registry.versions', 'view.global', 'deps']));
    expect(r.summary).toEqual({ ok: r.items.length, warn: 0, error: 0 });
  });

  it('全局配置损坏：该项为错误，其余能执行的检查照常输出，不抛出', () => {
    writeFileSync(client().context.paths.configFile, 'not = [toml');
    const r = client().doctor.check();
    expect(item(r, 'config.global')).toMatchObject({ level: 'error', path: client().context.paths.configFile });
    expect(ids(r)).toEqual(expect.arrayContaining(['harness.lock', 'agent.dir']));
    expect(item(r, 'skipped')).toMatchObject({ level: 'warn' });
    const out = run('doctor');
    expect(out.code).toBe(0);
    expect(out.out).toContain('❌ 全局配置无法解析');
  });

  it('项目配置、来源索引、harness.lock 损坏：各自报错，互不影响', () => {
    saveProjectConfig(cwd, { inherit_global: true, scenes: {} });
    writeFileSync(join(cwd, '.skills.toml'), 'x = [');
    writeFileSync(join(registry, '.skills-sources.toml'), 'schema = "9"\n');
    writeFileSync(client().context.paths.harnessLockFile, '= broken');
    const r = client('claude-code', cwd).doctor.check();
    expect(ids(r, 'error')).toEqual(expect.arrayContaining(['config.project', 'registry.sources', 'harness.lock']));
    expect(item(r, 'config.global')).toMatchObject({ level: 'ok' });
    expect(item(r, 'agent.dir')).toMatchObject({ level: 'ok' });
  });

  it('Agent 目录缺失', () => {
    rmSync(join(home, '.claude'), { recursive: true });
    const r = client().doctor.check();
    expect(item(r, 'agent.dir')).toMatchObject({ level: 'warn', path: join(home, '.claude') });
    expect(run('doctor').out).toContain('Agent 目录缺失');
  });

  it('版本目录名与 frontmatter 版本不一致', () => {
    mkdirSync(join(registry, 'gamma', '2.0.0'), { recursive: true });
    writeFileSync(join(registry, 'gamma', '2.0.0', 'SKILL.md'), skillMd('gamma', '2.1.0'));
    const r = client().doctor.check();
    expect(item(r, 'registry.version-mismatch', 'gamma')).toMatchObject({ level: 'warn', path: join(registry, 'gamma', '2.0.0') });
    expect(run('doctor').out).toMatch(/gamma.*目录名 2\.0\.0.*frontmatter.*2\.1\.0/);
  });
});

describe('视图检查', () => {
  it('悬空链接与过期副本：取自链接状态查询', () => {
    link(join(base, 'gone'), join(view, 'alpha'));
    writeFileSync(join(view, 'beta', 'SKILL.md'), 'edited');
    const r = client().doctor.check();
    expect(item(r, 'view.dangling', 'alpha')).toMatchObject({ level: 'error', scope: 'global', fix: 'relink', path: join(view, 'alpha') });
    expect(item(r, 'view.copy-stale', 'beta')).toMatchObject({ level: 'warn', scope: 'global', fix: 'recopy' });
    const states = Object.fromEntries(client().links.status().entries.map((e) => [e.name, e.state]));
    expect(states).toEqual({ alpha: 'dangling', beta: 'copy-stale' });
    const out = run('doctor').out;
    expect(out).toMatch(/❌ .*alpha.*悬空/);
    expect(out).toMatch(/⚠️ .*beta.*副本.*过期/);
    expect(out).toContain('skills doctor --fix');
  });

  it('全视图扫描：链接目标不存在、指向注册表之外、含 SKILL.md 却不在解析结果里', () => {
    link(join(base, 'gone'), join(view, 'ghost'));
    mkdirSync(join(base, 'elsewhere'));
    writeFileSync(join(base, 'elsewhere', 'SKILL.md'), skillMd('out'));
    link(join(base, 'elsewhere'), join(view, 'outside'));
    mkdirSync(join(view, 'stray'));
    writeFileSync(join(view, 'stray', 'SKILL.md'), skillMd('stray'));
    mkdirSync(join(view, 'notes')); // 没有 SKILL.md：不是技能，不报
    const r = client().doctor.check();
    expect(item(r, 'view.scan.dangling', 'ghost')).toMatchObject({ level: 'error', path: join(view, 'ghost') });
    expect(item(r, 'view.scan.outside', 'outside')).toMatchObject({ level: 'warn' });
    expect(item(r, 'view.scan.unmanaged', 'stray')).toMatchObject({ level: 'warn' });
    expect(r.items.some((i) => i.name === 'notes')).toBe(false);
    expect(r.items.filter((i) => i.fix)).toEqual([]);
    expect(run('doctor').out).toMatch(/ghost.*链接目标不存在/);
  });

  it('解析结果里的悬空链接只报一次', () => {
    link(join(base, 'gone'), join(view, 'alpha'));
    const r = client().doctor.check();
    expect(r.items.filter((i) => i.name === 'alpha').map((i) => i.id)).toEqual(['view.dangling']);
  });

  it('订阅解析失败：报错并继续扫描视图', () => {
    client().scene.add('alpha'); // 保证已同步
    rmSync(join(registry, 'beta'), { recursive: true });
    const r = client().doctor.check();
    expect(item(r, 'view.resolve')).toMatchObject({ level: 'error' });
    expect(item(r, 'view.scan.unmanaged', 'beta')).toMatchObject({ level: 'warn' });
  });
});

describe('检出投影被外部改动', () => {
  function useHarness() {
    const c = client();
    c.mcp.add({ name: 'search', type: 'stdio', command: 'npx', args: ['-y', 'mcp-search'] });
    c.harness.add('dev', { scene: 'general' });
    c.harness.addMcp('dev', 'search');
    c.harness.setModel('dev', 'model-dev');
    c.harness.use('dev', { dryRun: false });
    return c;
  }
  const lockFile = () => client().context.paths.harnessLockFile;
  // scene-model 任务 2.7：harness.lock 改为按目标文件分条（schema 2），不再有顶层 mcp_file / model_file 行，改用读取函数取路径。
  const lockField = (key: 'mcp_file' | 'model_file'): string => {
    const lock = readHarnessLock(lockFile())!;
    return (key === 'mcp_file' ? lock.mcpFile : lock.modelFile)!;
  };

  it('投影后未改动：通过', () => {
    const r = useHarness().doctor.check();
    expect(item(r, 'harness.mcp')).toMatchObject({ level: 'ok' });
    expect(item(r, 'harness.model')).toMatchObject({ level: 'ok' });
  });

  it('用户手改了受管的 MCP 条目或模型：报告外部改动', () => {
    const c = useHarness();
    const mcpFile = lockField('mcp_file');
    const json = JSON.parse(readFileSync(mcpFile, 'utf8'));
    json.mcpServers.search.command = 'node';
    writeFileSync(mcpFile, JSON.stringify(json));
    const modelFile = lockField('model_file');
    const model = JSON.parse(readFileSync(modelFile, 'utf8'));
    model.model = 'hand-edited';
    writeFileSync(modelFile, JSON.stringify(model));
    const r = c.doctor.check();
    expect(item(r, 'harness.mcp')).toMatchObject({ level: 'warn', path: mcpFile });
    expect(item(r, 'harness.model')).toMatchObject({ level: 'warn', path: modelFile });
    expect(run('doctor').out).toContain('投影被外部改动');
  });

  it('只改了定义库里的定义、未重新投影：不报告', () => {
    const c = useHarness();
    c.mcp.remove('search');
    c.mcp.add({ name: 'search', type: 'stdio', command: 'changed', args: [] });
    expect(item(c.doctor.check(), 'harness.mcp')).toMatchObject({ level: 'ok' });
  });

  it('旧锁没有摘要：无法判断', () => {
    const c = useHarness();
    const kept = readFileSync(lockFile(), 'utf8').split('\n').filter((l) => !/^(mcp|model)_digest =/.test(l));
    writeFileSync(lockFile(), kept.join('\n'));
    const r = c.doctor.check();
    expect(item(r, 'harness.mcp')).toMatchObject({ level: 'warn' });
    // scene-model 任务 7.8：harness use 触发迁移，提示改为新命令
    expect(item(r, 'harness.mcp')!.message).toContain('无法判断，重新执行 skills use 后可检查');
    expect(item(r, 'harness.model')!.message).toContain('无法判断');
  });
});

describe('依赖扫描保持不变', () => {
  it('doctor.run() 的结果不变，健康检查里包含同样的发现', () => {
    plant('gamma', '1.0.0', '\n使用前先运行 alpha 技能。\n');
    const c = client();
    const findings = c.doctor.run();
    expect(findings).toEqual([expect.objectContaining({ skill: 'gamma', suggested: ['alpha'] })]);
    const r = c.doctor.check();
    expect(r.findings).toEqual(findings);
    expect(item(r, 'deps', 'gamma')).toMatchObject({ level: 'warn' });
  });
});

describe('命令行 doctor：默认只报告', () => {
  it('逐项输出 ✓、⚠️、❌ 与合计', () => {
    link(join(base, 'gone'), join(view, 'alpha'));
    writeFileSync(join(view, 'beta', 'SKILL.md'), 'edited');
    const lines = run('doctor').out.split('\n');
    expect(lines.some((l) => l.startsWith('✓ '))).toBe(true);
    expect(lines.some((l) => l.startsWith('⚠️ '))).toBe(true);
    expect(lines.some((l) => l.startsWith('❌ '))).toBe(true);
    expect(lines.at(-1)).toMatch(/合计: \d+ 项通过，1 项警告，1 项错误/);
  });

  it('只读：视图、注册表、配置在命令前后逐字节不变', () => {
    link(join(base, 'gone'), join(view, 'alpha'));
    writeFileSync(join(view, 'beta', 'SKILL.md'), 'edited');
    const before = snapshot(home);
    run('doctor');
    cli([...AGENT, '--json', 'doctor'], { home, cwd });
    expect(snapshot(home)).toEqual(before);
  });

  it('--json 与 SDK 的 doctor.check() 一致', () => {
    const body = JSON.parse(cli([...AGENT, '--json', 'doctor'], { home, cwd }).out);
    expect(body.ok).toBe(true);
    expect(body.data).toEqual(JSON.parse(JSON.stringify(client('claude-code', cwd).doctor.check())));
  });
});

// scene-model 任务 5.6：摘要按目标逐条检查（含 Codex 的 TOML）；迁移状态检查
describe('scene-model：按目标的投影检查与迁移状态', () => {
  function sm(agent: string, migrate = true) {
    const home = mkdtempSync(join(tmpdir(), 'hc-sm-'));
    const fx = sceneFixture('multi-diff', home);
    const run = (cwd: string, ...args: string[]) => sceneCli(args, { home, cwd, env: sceneEnv(home, agent) });
    if (migrate) expect(run(home, 'migrate', '--apply').code).toBe(0);
    if (migrate) {
      sceneUpdateWb(sceneWbPath(home), (w) => {
        w.mcp.search = { name: 'search', type: 'stdio', command: 'npx' };
        w.scenes.work.mcp = ['search'];
        w.scenes.work.model = { name: 'o3' };
      });
    }
    const doctor = (cwd = home) => JSON.parse(run(cwd, 'doctor', '--json').out).data.items as Array<{ id: string; level: string; message: string; path?: string }>;
    const tree = (): Record<string, string> => {
      const out: Record<string, string> = {};
      const walk = (d: string): void => {
        for (const n of readdirSync(d)) {
          const p = join(d, n);
          if (sceneStat(p).isDirectory()) walk(p);
          else out[sceneRel(home, p)] = readFileSync(p, 'base64');
        }
      };
      walk(home);
      return out;
    };
    return { home, project: fx.project, run, doctor, tree, done: () => rmSync(home, { recursive: true, force: true }) };
  }

  it('Codex 的 TOML：手改受管表里的 command 被检出', () => {
    const t = sm('codex');
    try {
      t.run(t.home, 'use', 'work');
      expect(t.doctor().filter((i) => i.level === 'warn' && i.message.includes('被外部改动'))).toEqual([]);
      const file = join(t.home, '.codex', 'config.toml');
      writeFileSync(file, readFileSync(file, 'utf8').replace('command = "npx"', 'command = "hand"'));
      const hits = t.doctor().filter((i) => i.message.includes('被外部改动'));
      expect(hits).toHaveLength(1);
      expect(hits[0].path).toBe(file);
      expect(hits[0].message).toContain('skills use');
    } finally {
      t.done();
    }
  });

  it('多个目标逐条检查：只报告被手改的那个文件', () => {
    const t = sm('claude-code');
    try {
      t.run(t.home, 'use', 'work');
      t.run(t.project, 'use', 'work', '--scope', 'project');
      const projectFile = join(t.project, '.mcp.json');
      const doc = JSON.parse(readFileSync(projectFile, 'utf8'));
      doc.mcpServers.search.command = 'hand';
      writeFileSync(projectFile, JSON.stringify(doc));
      const hits = t.doctor().filter((i) => i.message.includes('被外部改动'));
      expect(hits.map((h) => h.path)).toEqual([projectFile]);
    } finally {
      t.done();
    }
  });

  it('只改了定义库、尚未重新投影：不报告外部改动', () => {
    const t = sm('claude-code');
    try {
      t.run(t.home, 'use', 'work');
      t.run(t.home, 'mcp', 'edit', 'search', '--command', 'uvx');
      expect(t.doctor().some((i) => i.message.includes('被外部改动'))).toBe(false);
    } finally {
      t.done();
    }
  });

  it('未完成迁移的残留：报错并提示下一条命令会自动复原；doctor 不改动文件', () => {
    const t = sm('claude-code');
    try {
      writeFileSync(join(sceneDirname(sceneWbPath(t.home)), 'workbench.migration.json'), '{}');
      const before = t.tree();
      const hit = t.doctor().find((i) => i.id === 'migration.residue')!;
      expect(hit.level).toBe('error');
      expect(hit.message).toContain('自动复原');
      expect(t.tree()).toEqual(before);
    } finally {
      t.done();
    }
  });

  it('被 --skip-agent 排除的 Agent：警告', () => {
    const t = sm('claude-code');
    try {
      sceneUpdateWb(sceneWbPath(t.home), (w) => void (w.skippedAgents = ['codex']));
      const hit = t.doctor().find((i) => i.id === 'migration.skipped')!;
      expect(hit.level).toBe('warn');
      expect(hit.message).toContain('codex');
    } finally {
      t.done();
    }
  });

  it('共享场景文件无法解析：报错', () => {
    const t = sm('claude-code');
    try {
      writeFileSync(sceneWbPath(t.home), 'scenes = [');
      expect(t.doctor().find((i) => i.id === 'workbench')!.level).toBe('error');
    } finally {
      t.done();
    }
  });

  it('未迁移时 doctor 不触发迁移、不写文件', () => {
    const t = sm('claude-code', false);
    try {
      const before = t.tree();
      t.doctor();
      expect(sceneExists(sceneWbPath(t.home))).toBe(false);
      expect(t.tree()).toEqual(before);
      void sceneReadWb;
    } finally {
      t.done();
    }
  });
});

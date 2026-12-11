// registry-foundation C2 任务 3.2：import 与只做引导的 init（规格 skill-lifecycle“导入已有视图”“init 只做首次引导”）。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readSources } from '../src/registry/sources.js';
import { createClient } from '../src/sdk/index.js';
import { cli, makeCwd } from './_cli.js';
import { skillMd } from './_zip.js';

let base: string;
let home: string;
let cwd: string;
let registry: string;
let view: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sr-import-'));
  home = join(base, 'home');
  cwd = makeCwd(base);
  registry = join(home, '.skills-registry');
  view = join(home, '.claude', 'skills');
  for (const name of ['one', 'two']) {
    mkdirSync(join(view, name), { recursive: true });
    writeFileSync(join(view, name, 'SKILL.md'), skillMd(name, '1.0.0'));
    writeFileSync(join(view, name, 'notes.md'), `notes ${name}\n`);
  }
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const AGENT = ['--agent', 'claude-code'];
const run = (...args: string[]) => cli([...AGENT, ...args], { home, cwd });
const runJson = (...args: string[]) => JSON.parse(cli([...AGENT, '--json', ...args], { home, cwd }).out);
const configFile = () => createClient({ agent: 'claude-code', home, env: {} }).context.paths.configFile;

function snapshot(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!existsSync(root)) return out;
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

describe('import', () => {
  it('预览：列出待复制的技能，主目录零写入', () => {
    const before = snapshot(home);
    const r = run('import');
    expect(r.out).toContain('(待复制) one@1.0.0');
    expect(r.out).toContain('(待复制) two@1.0.0');
    expect(r.out).toContain('预览模式（未改动）');
    expect(snapshot(home)).toEqual(before);
  });

  it('执行：技能进入注册表，原视图不变，创建全局配置，来源记为 import', () => {
    const viewBefore = snapshot(view);
    const r = run('import', '--apply');
    expect(r.out).toContain('已吸入注册表');
    expect(readFileSync(join(registry, 'one', '1.0.0', 'notes.md'), 'utf8')).toBe('notes one\n');
    expect(existsSync(join(registry, 'two', '1.0.0', 'SKILL.md'))).toBe(true);
    expect(snapshot(view)).toEqual(viewBefore);
    expect(existsSync(configFile())).toBe(true);
    const sources = readSources(registry).sort((a, b) => a.name.localeCompare(b.name));
    expect(sources).toHaveLength(2);
    expect(sources[0]).toMatchObject({ name: 'one', version: '1.0.0', kind: 'import', location: join(view, 'one'), subpath: '' });
    expect(sources[0].hash).toMatch(/^tree:sha256:[0-9a-f]{64}$/);
  });

  it('已存在的版本跳过：注册表原内容不变，也不新增来源记录', () => {
    mkdirSync(join(registry, 'one', '1.0.0'), { recursive: true });
    writeFileSync(join(registry, 'one', '1.0.0', 'SKILL.md'), `${skillMd('one', '1.0.0')}\nregistry copy\n`);
    expect(run('import').out).toContain('(已存在) one@1.0.0');
    run('import', '--apply');
    expect(readFileSync(join(registry, 'one', '1.0.0', 'SKILL.md'), 'utf8')).toContain('registry copy');
    expect(readSources(registry).map((s) => s.name)).toEqual(['two']);
  });

  it('--project：导入项目视图并创建 .skills.toml；没有项目根时报告', () => {
    mkdirSync(join(cwd, '.claude', 'skills', 'proj-skill'), { recursive: true });
    writeFileSync(join(cwd, '.claude', 'skills', 'proj-skill', 'SKILL.md'), skillMd('proj-skill', '2.0.0'));
    run('import', '--project', '--apply');
    expect(existsSync(join(registry, 'proj-skill', '2.0.0', 'SKILL.md'))).toBe(true);
    expect(readFileSync(join(cwd, '.skills.toml'), 'utf8')).toContain('proj-skill@2.0.0');
    expect(existsSync(join(registry, 'one'))).toBe(false);

    const noRoot = join(base, 'no-root');
    mkdirSync(noRoot);
    const r = cli([...AGENT, 'import', '--project'], { home, cwd: noRoot });
    expect(r.err).toContain('未识别到项目根目录');
  });

  it('SDK：registry.import 的返回结构与旧的 registry.init 相同', () => {
    const c = createClient({ agent: 'claude-code', home, env: {} });
    const preview = c.registry.import({ apply: false });
    expect(preview).toMatchObject({ status: 'ok', projectOnly: false, source: view, registry });
    expect(preview.status === 'ok' && preview.plans.map((p) => `${p.name}@${p.version}:${p.exists}`).sort()).toEqual([
      'one@1.0.0:false',
      'two@1.0.0:false',
    ]);
    const applied = c.registry.import({ apply: true });
    expect(applied.status === 'ok' && applied.applied).toMatchObject({ createdConfig: configFile(), createdProjectConfig: false });
    expect(c.registry.import({ apply: false, projectOnly: true })).toEqual({ status: 'no-project-root' });
  });
});

describe('init 只做首次引导', () => {
  it('创建含 general 场景的全局配置，列出检测到的 Agent，提示 import；不吸入技能', () => {
    const r = run('init');
    expect(r.code).toBe(0);
    expect(r.out).toContain('已创建配置');
    expect(r.out).toContain('claude-code');
    expect(r.out).toContain('skills import');
    expect(readFileSync(configFile(), 'utf8')).toContain('general');
    expect(existsSync(registry) ? readdirSync(registry) : []).toEqual([]);
  });

  it('配置已存在：跳过并说明，不改配置', () => {
    run('init');
    const before = readFileSync(configFile(), 'utf8');
    const r = run('init');
    expect(r.out).toContain('配置已存在');
    expect(readFileSync(configFile(), 'utf8')).toBe(before);
    expect(runJson('init').data).toMatchObject({ status: 'ok', created: false, configFile: configFile() });
  });

  it('init --apply 与 init --project 只提示改用 import，不写任何东西', () => {
    const before = snapshot(home);
    const a = run('init', '--apply');
    expect(a.out).toContain('skills import --apply');
    const p = run('init', '--project');
    expect(p.out).toContain('skills import --project');
    expect(snapshot(home)).toEqual(before);
    expect(runJson('init', '--apply').data).toMatchObject({ status: 'moved', use: 'import --apply' });
  });

  it('SDK：registry.init 不接受参数，返回检测到的 Agent', () => {
    const c = createClient({ agent: 'claude-code', home, env: {} });
    const r = c.registry.init();
    expect(r).toMatchObject({ status: 'ok', created: true });
    expect(r.agents).toContain('claude-code');
  });
});

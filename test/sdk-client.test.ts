// SDK client（agent-adapter-sdk 任务 4.4）：分组与稳定性标注、每个方法的返回结构、agent.info() 的路径/证据/告警、
// 不从 cwd 推断项目根、两个 client 交错调用互不串扰。全部在临时主目录下进行。
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createClient, detectAgents } from '../src/sdk/index.js';
import type { Client } from '../src/sdk/index.js';
import { normalizeDeep, normalizer } from './_norm.js';

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sdk-client-'));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

function seed(home: string, skills: Array<[string, string, string?]>): void {
  for (const [name, version, body] of skills) {
    const d = join(home, '.skills-registry', name, version);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'SKILL.md'), `---\nname: ${name}\nversion: ${version}\n---\n${body ?? `# ${name}`}\n`);
  }
}

function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(dir, p).split('\\').join('/')] = createHash('sha1').update(readFileSync(p)).digest('hex');
    }
  };
  walk(dir);
  return out;
}

describe('createClient：分组与稳定性标注', () => {
  it('稳定分组标“稳定”，实验分组带 @experimental', () => {
    const src = readFileSync(join(__dirname, '..', 'src', 'sdk', 'client.ts'), 'utf8').replace(/\r\n/g, '\n');
    const marker = (group: string) => new RegExp(`/\\*\\*([^*]|\\*(?!/))*\\*/\\n  ${group}: \\{`).exec(src)?.[0] ?? '';
    for (const g of ['agent', 'sync', 'settings']) expect(marker(g), g).toContain('稳定');
    for (const g of ['scene', 'registry', 'harness', 'mcp', 'backups', 'doctor']) expect(marker(g), g).toContain('@experimental');
  });

  it('client 只暴露约定的分组', () => {
    const home = join(base, 'h');
    mkdirSync(home);
    const c = createClient({ agent: 'codex', home, env: {} });
    expect(Object.keys(c).sort()).toEqual(
      // scene-model 任务 3.5 新增 migrate 分组、任务 4.5 新增 projects 分组、任务 7.2 新增 config 分组（均 @experimental）
      ['agent', 'backups', 'config', 'context', 'doctor', 'harness', 'links', 'mcp', 'migrate', 'projects', 'registry', 'scene', 'settings', 'sync', 'withProjectRoot'].sort(),
    );
  });

  it('不从进程当前目录推断项目根', () => {
    const home = join(base, 'h');
    mkdirSync(home);
    const c = createClient({ agent: 'codex', home, env: {} });
    expect(c.context.projectRoot).toBeUndefined();
    expect(c.scene.add('x', { project: true })).toEqual({ status: 'no-project-root' });
    expect(c.registry.import({ apply: false, projectOnly: true })).toEqual({ status: 'no-project-root' });
  });
});

describe('agent.info()', () => {
  it('名称、路径、各面的证据状态', () => {
    const home = join(base, 'h');
    mkdirSync(home);
    const info = createClient({ agent: 'claude', home, env: {} }).agent.info();
    expect(info.name).toBe('claude-code');
    expect(info.paths.viewDir).toBe(join(home, '.claude', 'skills'));
    expect(info.paths.configFile).toBe(join(home, '.config', 'skills-claude-code', 'config.toml'));
    expect(info.surfaces.map((s) => s.surface)).toEqual(expect.arrayContaining(['detect', 'skills', 'link', 'mcp', 'model']));
    for (const s of info.surfaces) {
      expect(s.label).not.toBe('缺少证据');
      expect(typeof s.drivesDefault).toBe('boolean');
    }
    expect(info.warnings).toEqual([]);
  });

  it('告警：自定义配置目录不跟随；存在另一个 Agent 的配置', () => {
    const home = join(base, 'h');
    mkdirSync(join(home, '.config', 'skills'), { recursive: true });
    writeFileSync(join(home, '.config', 'skills', 'config.toml'), 'active_scene = "general"\n');
    const info = createClient({ agent: 'claude-code', home, env: { CLAUDE_CONFIG_DIR: '/custom/claude' } }).agent.info();
    expect(info.warnings).toEqual([
      '检测到自定义配置目录 CLAUDE_CONFIG_DIR=/custom/claude，当前版本不跟随，仍使用默认路径',
      `存在 workbuddy 的配置：${join(home, '.config', 'skills', 'config.toml')}`,
    ]);
    // 告警不改变路径
    expect(info.paths.viewDir).toBe(join(home, '.claude', 'skills'));
  });

  it('detect() 与 detectAgents() 一致，只看目录是否存在', () => {
    const home = join(base, 'h');
    mkdirSync(join(home, '.claude'), { recursive: true });
    const viaClient = createClient({ agent: 'codex', home, env: {} }).agent.detect();
    const direct = detectAgents({ home, env: {} });
    expect(viaClient).toEqual(direct);
    expect(direct.filter((d) => d.installed).map((d) => d.name)).toEqual(['claude-code']);
  });
});

describe('每个 client 方法的返回结构', () => {
  it('claude-code，在临时主目录与项目中依次调用全部方法', () => {
    const home = join(base, 'home');
    const project = join(base, 'proj');
    mkdirSync(home);
    mkdirSync(project);
    writeFileSync(join(project, '.skills.toml'), 'name = "proj"\n');
    seed(home, [
      ['alpha', '1.0.0', '用到 beta'],
      ['beta', '1.0.0'],
      ['gamma', '2.0.0'],
    ]);
    const c: Client = createClient({ agent: 'claude-code', home, projectRoot: project, env: {} });
    const out: Record<string, unknown> = {};
    const call = (key: string, fn: () => unknown) => {
      out[key] = fn();
    };

    call('registry.init.preview', () => c.registry.import({ apply: false }));
    call('registry.init.apply', () => c.registry.import({ apply: true }));
    call('settings.set', () => c.settings.set({ link: 'copy' })); // 不依赖本机能否建 symlink
    call('settings.get', () => c.settings.get());
    call('scene.create', () => c.scene.create('work'));
    call('scene.create.dup', () => c.scene.create('work'));
    call('scene.list', () => c.scene.list());
    call('scene.setActive', () => c.scene.setActive('work'));
    call('scene.add.global', () => c.scene.add('alpha'));
    call('scene.add.project', () => c.scene.add('gamma', { project: true }));
    call('scene.effective', () => c.scene.effective());
    call('scene.overview', () => c.scene.overview());
    call('scene.why', () => c.scene.why('alpha'));
    call('scene.use', () => c.scene.use('work'));
    call('sync.run.dry', () => c.sync.run({ prune: true, dryRun: true }));
    call('sync.restore.missing', () => c.sync.restore(join(base, 'nope')));
    call('registry.orphans', () => c.registry.orphans());
    call('doctor.run', () => c.doctor.run());
    call('mcp.add', () => c.mcp.add({ name: 'search', type: 'stdio', command: 'npx', args: ['-y', 's'] }));
    call('mcp.add.dup', () => c.mcp.add({ name: 'search', type: 'stdio', command: 'npx' }));
    call('mcp.list', () => c.mcp.list());
    call('harness.add', () => c.harness.add('dev'));
    call('harness.add.dup', () => c.harness.add('dev'));
    call('harness.addMcp', () => c.harness.addMcp('dev', 'search'));
    call('harness.addMcp.undefined', () => c.harness.addMcp('dev', 'ghost', { requireDefined: true }));
    call('harness.setModel', () => c.harness.setModel('dev', 'sonnet'));
    call('harness.setScene', () => c.harness.setScene('dev', 'work'));
    call('harness.list', () => c.harness.list());
    call('harness.use.dry', () => c.harness.use('dev', { dryRun: true }));
    call('harness.use', () => c.harness.use('dev'));
    call('harness.use.missing', () => c.harness.use('nope'));
    call('harness.restore', () => c.harness.restore('dev'));
    call('harness.removeMcp', () => c.harness.removeMcp('dev', 'search'));
    call('harness.remove', () => c.harness.remove('dev'));
    call('harness.remove.missing', () => c.harness.remove('dev'));
    call('mcp.remove', () => c.mcp.remove('search'));
    call('mcp.remove.missing', () => c.mcp.remove('search'));
    call('scene.remove.global', () => c.scene.remove('alpha'));
    call('scene.delete', () => c.scene.delete('work'));

    // 动作条目都有 code 与 message
    const actions = JSON.stringify(out).match(/"code":"[^"]+","message"/g) ?? [];
    expect(actions.length).toBeGreaterThan(5);
    expect(JSON.stringify(out)).not.toContain('"code":"other"');

    // 依赖技能目录内容的哈希字段不在结果里；归一化临时路径与时间戳后做快照
    const norm = normalizer({ '<PROJ>': project, '<HOME>': home, '<BASE>': base });
    expect(normalizeDeep(out, norm)).toMatchSnapshot();
  });
});

describe('两个 client 交错调用互不串扰', () => {
  it('claude-code 与 codex', () => {
    const homeA = join(base, 'A');
    const homeB = join(base, 'B');
    for (const h of [homeA, homeB]) {
      mkdirSync(h);
      seed(h, [['alpha', '1.0.0'], ['beta', '1.0.0']]);
    }
    const a = createClient({ agent: 'claude-code', home: homeA, env: {} });
    const b = createClient({ agent: 'codex', home: homeB, env: {} });
    const steps: Array<[Client, string, () => unknown]> = [
      [a, homeA, () => a.settings.set({ link: 'copy' })],
      [b, homeB, () => b.settings.set({ link: 'copy' })],
      [a, homeA, () => a.scene.add('alpha')],
      [b, homeB, () => b.scene.add('beta')],
      [a, homeA, () => a.mcp.add({ name: 's', type: 'stdio', command: 'npx' })],
      [a, homeA, () => a.harness.add('dev')],
      [a, homeA, () => a.harness.addMcp('dev', 's')],
      [b, homeB, () => b.harness.add('dev')],
      [a, homeA, () => a.harness.use('dev')],
      [b, homeB, () => b.harness.use('dev')],
      [b, homeB, () => b.sync.run({ prune: true, dryRun: false })],
    ];
    for (const [, home, fn] of steps) {
      const other = home === homeA ? homeB : homeA;
      const before = tree(other);
      fn();
      expect(tree(other)).toEqual(before);
    }
    // scene-model 任务 7.8：第一次 scene.add 触发迁移，宽松模式空 general（= 全部技能）先展开为 [alpha, beta]，
    // 之后的 add 不再改变它；harness use dev 激活场景 dev 本身。互不串扰由上面每一步的 tree 比较保证。
    const general = (c: Client) => {
      const r = c.scene.show('general');
      return r.status === 'ok' ? r.shared.skills : [];
    };
    expect(general(a)).toEqual(['alpha', 'beta']);
    expect(general(b)).toEqual(['alpha', 'beta']);
    expect(a.scene.list().active).toBe('dev');
    expect(b.scene.list().active).toBe('dev');
    expect(JSON.parse(readFileSync(join(homeA, '.claude.json'), 'utf8')).mcpServers.s.command).toBe('npx');
  });
});

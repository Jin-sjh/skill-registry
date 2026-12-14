// 规格校验（vr-spec-verify）发现的缺口补测：
// - 自定义 Agent 只写描述即可经 --agent 完成同步（agent-adapters）
// - 设置 CODEX_HOME 时 codex 的告警与路径（agent-adapters）
// - 移除未订阅的技能返回 not-subscribed，不抛出，命令行文字不变（sdk-client）
// - 恢复按当前策略重建链接（view-linking）
// - 链接状态用视图 lock 区分 copy-stale 与 foreign（view-linking）
// 全部在临时主目录内进行。
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createClient } from '../src/sdk/index.js';
import { cli, makeCwd } from './_cli.js';

let base: string;
let home: string;
let cwd: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'spec-gaps-'));
  home = join(base, 'home');
  cwd = makeCwd(base);
  for (const name of ['alpha', 'beta']) {
    const d = join(home, '.skills-registry', name, '1.0.0');
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'SKILL.md'), `---\nname: ${name}\nversion: 1.0.0\n---\n# ${name}\n`);
  }
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe('自定义 Agent 只写描述', () => {
  it('agents.toml 只写 name 与 view_dir：可被 --agent 指定并完成同步，无需改代码', () => {
    const view = join(home, 'my-agent-skills');
    mkdirSync(join(home, '.config', 'skills'), { recursive: true });
    writeFileSync(
      join(home, '.config', 'skills', 'agents.toml'),
      `[[agents]]\nname = "MyAgent"\nview_dir = ${JSON.stringify(view)}\n`,
    );
    const r = cli(['--agent', 'MyAgent', '--json', 'sync'], { home, cwd });
    expect(r.code).toBe(0);
    const body = JSON.parse(r.out);
    expect(body.agent).toEqual({ name: 'MyAgent', source: 'explicit' });
    expect(body.data.agents[0].sync.summary.globalCount).toBe(2); // scene-model 任务 7.8：sync 走多 Agent 入口
    for (const n of ['alpha', 'beta']) expect(existsSync(join(view, n, 'SKILL.md'))).toBe(true);
    // 出现在 Agent 列表里
    expect(createClient({ agent: 'MyAgent', home, env: {} }).agent.detect().map((d) => d.name)).toContain('MyAgent');
  });
});

describe('CODEX_HOME', () => {
  it('codex：路径与未设置时相同，信息里有一条“不跟随”的告警', () => {
    const plain = createClient({ agent: 'codex', home, env: {} }).agent.info();
    const withEnv = createClient({ agent: 'codex', home, env: { CODEX_HOME: join(base, 'elsewhere') } }).agent.info();
    expect(withEnv.paths).toEqual(plain.paths);
    expect(withEnv.warnings).toContain(
      `检测到自定义配置目录 CODEX_HOME=${join(base, 'elsewhere')}，当前版本不跟随，仍使用默认路径`,
    );
    expect(plain.warnings.some((w) => w.includes('CODEX_HOME'))).toBe(false);
  });
});

describe('移除未订阅的技能', () => {
  it('SDK 返回 not-subscribed、不抛出；已订阅的返回 ok', () => {
    const c = createClient({ agent: 'codex', home, env: {} });
    c.scene.add('alpha');
    expect(c.scene.remove('alpha').status).toBe('ok');
    expect(c.scene.remove('ghost').status).toBe('not-subscribed');
    expect(c.scene.remove('ghost', { project: true }).status).toBe('no-project-root');
  });

  // scene-model 任务 7.8：命令行改走新模型，按 scene-activation“remove 对未订阅项明确提示”输出
  it('命令行提示“不在场景的订阅里”，--json 带 not-subscribed', () => {
    const text = cli(['--agent', 'codex', 'remove', 'ghost'], { home, cwd });
    expect(text.err.split('\n')[0]).toBe('ghost 不在场景 general 的订阅里');
    const json = JSON.parse(cli(['--agent', 'codex', '--json', 'remove', 'ghost'], { home, cwd }).out);
    expect(json.data.status).toBe('not-subscribed');
  });
});

describe('恢复按当前策略重建链接', () => {
  // 视图里放一个指向注册表的目录链接（Windows 上用 junction，不需要权限），备份后恢复
  function viewWithLink(agent: string) {
    const c = createClient({ agent, home, env: {} });
    const view = c.agent.info().paths.viewDir;
    mkdirSync(view, { recursive: true });
    symlinkSync(join(home, '.skills-registry', 'alpha', '1.0.0'), join(view, 'alpha'), process.platform === 'win32' ? 'junction' : 'dir');
    return { c, view };
  }

  it('配置 link = copy：恢复时复制，不建链接', () => {
    const { c, view } = viewWithLink('workbuddy');
    const cfg = join(c.agent.info().paths.configFile);
    mkdirSync(join(cfg, '..'), { recursive: true });
    writeFileSync(cfg, 'active_scene = "general"\nmode = "lenient"\nlink = "copy"\n');
    const sync = c.sync.run({ prune: false, dryRun: false });
    const bak = sync.actions.find((a) => a.code === 'backup.created')!.path!;
    const r = c.sync.restore(bak);
    const lines = r.actions.map((a) => a.code);
    expect(lines).toContain('link.restore-copied');
    expect(lstatSync(join(view, 'alpha')).isSymbolicLink()).toBe(false);
    expect(readFileSync(join(view, 'alpha', 'SKILL.md'), 'utf-8')).toContain('# alpha');
  });

  it('codex（auto 顺序不含 junction）在 link = auto 下恢复：不出现 junction', () => {
    const { c } = viewWithLink('codex');
    const cfg = c.agent.info().paths.configFile;
    mkdirSync(join(cfg, '..'), { recursive: true });
    writeFileSync(cfg, 'active_scene = "general"\nmode = "lenient"\nlink = "auto"\n');
    const sync = c.sync.run({ prune: false, dryRun: false });
    const bak = sync.actions.find((a) => a.code === 'backup.created')!.path!;
    const msgs = c.sync.restore(bak).actions.map((a) => a.message);
    expect(msgs.some((m) => m.includes('junction'))).toBe(false);
  });
});

describe('链接状态与 lock', () => {
  it('同步过的副本被改动 → copy-stale；用户自己放的同名目录 → foreign', () => {
    const c = createClient({ agent: 'workbuddy', home, env: {} });
    const cfg = c.agent.info().paths.configFile;
    mkdirSync(join(cfg, '..'), { recursive: true });
    writeFileSync(cfg, 'active_scene = "only"\nmode = "lenient"\nlink = "copy"\n[scenes.only]\nglobal = ["alpha"]\n');
    c.sync.run({ prune: false, dryRun: false });
    const view = c.agent.info().paths.viewDir;
    writeFileSync(join(view, 'alpha', 'SKILL.md'), '# edited');
    writeFileSync(cfg, 'active_scene = "only"\nmode = "lenient"\nlink = "copy"\n[scenes.only]\nglobal = ["alpha", "beta"]\n');
    mkdirSync(join(view, 'beta'));
    writeFileSync(join(view, 'beta', 'SKILL.md'), '# user beta');
    const states = Object.fromEntries(c.links.status().entries.map((e) => [e.name, e.state]));
    expect(states).toEqual({ alpha: 'copy-stale', beta: 'foreign' });
  });

  it('lock 损坏时抛出 LOCK_CORRUPT', () => {
    const c = createClient({ agent: 'workbuddy', home, env: {} });
    const lock = c.agent.info().paths.lockFile;
    mkdirSync(join(lock, '..'), { recursive: true });
    writeFileSync(lock, 'this is = = not toml');
    expect(() => c.links.status()).toThrow(expect.objectContaining({ code: 'LOCK_CORRUPT' }));
  });
});

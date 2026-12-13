// scene-model 任务 3.5：migrate 命令与回退（design D3“回退”）。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { defaultConfig, saveConfig } from '../src/config.js';
import { buildContext } from '../src/sdk/context.js';
import { readAgentConfig } from '../src/scenes/agent-config.js';
import { updateAgentSettings } from '../src/scenes/load.js';
import { emptyScene, readWorkbench, updateWorkbench, workbenchPath } from '../src/scenes/store.js';
import { cli } from './_cli.js';
import { buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';
import type { FixtureName } from './fixtures/scene-legacy/build.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function tree(root: string, filter: (rel: string) => boolean = () => true): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      const rel = relative(root, p).replace(/\\/g, '/');
      if (statSync(p).isDirectory()) walk(p);
      else if (filter(rel)) out[rel] = readFileSync(p, 'base64');
    }
  };
  walk(root);
  return out;
}
const inConfig = (rel: string): boolean => rel.startsWith('.config/');
const outsideConfig = (rel: string): boolean => !inConfig(rel);

function setup(name: FixtureName): { home: string; cwd: string; run: (...args: string[]) => ReturnType<typeof cli> } {
  const home = mkdtempSync(join(tmpdir(), 'mc-'));
  dirs.push(home);
  const fx = buildFixture(name, home);
  const run = (...args: string[]) => cli(args, { home, cwd: fx.project, env: sandboxEnv(home, 'workbuddy') });
  return { home, cwd: fx.project, run };
}
const cfgFile = (home: string, agent: string) => buildContext({ agent, home, env: sandboxEnv(home) }).paths.configFile;
const json = (r: { out: string }) => JSON.parse(r.out).data;

describe('migrate', () => {
  it('预览：零写入，列出各 Agent 与改动', () => {
    const { home, run } = setup('harness');
    const before = tree(home);
    const r = run('migrate');
    expect(r.code).toBe(0);
    expect(tree(home)).toEqual(before);
    expect(r.out).toContain('claude-code');
    expect(r.out).toContain('dev → dev-harness');
    expect(r.out).toContain('skills migrate --apply');
    expect(json(run('migrate', '--json'))).toMatchObject({ status: 'preview', agents: [{ agent: 'claude-code', created: false }] });
  });

  it('--apply：执行迁移；再次运行时没有可迁移的内容', () => {
    const { home, run } = setup('multi-diff');
    const r = run('migrate', '--apply');
    expect(r.code).toBe(0);
    expect(r.out).toContain('已迁移');
    for (const a of ['workbuddy', 'claude-code', 'codex']) expect(readAgentConfig(cfgFile(home, a)).kind).toBe('v2');
    expect(json(run('migrate', '--json'))).toMatchObject({ status: 'nothing' });
  });

  it('--skip-agent：该 Agent 保持旧配置，记入 skipped_agents', () => {
    const { home, run } = setup('multi-diff');
    const codex = readFileSync(cfgFile(home, 'codex'), 'base64');
    run('migrate', '--apply', '--skip-agent', 'codex');
    expect(readFileSync(cfgFile(home, 'codex'), 'base64')).toBe(codex);
    expect(readWorkbench(workbenchPath(home))!.skippedAgents).toEqual(['codex']);
    expect(readWorkbench(workbenchPath(home))!.migratedFrom).toEqual(['workbuddy', 'claude-code']);
  });

  it('不合法的场景名：报告阻塞原因；--rename 后可以迁移', () => {
    const home = mkdtempSync(join(tmpdir(), 'mc-'));
    dirs.push(home);
    const cwd = join(home, 'proj');
    mkdirSync(join(cwd, '.git'), { recursive: true });
    const cfg = defaultConfig();
    cfg.scenes['a/b'] = { global: [] };
    saveConfig(cfg, cfgFile(home, 'workbuddy'));
    const run = (...args: string[]) => cli(args, { home, cwd, env: sandboxEnv(home, 'workbuddy') });
    const before = tree(home);
    const blocked = run('migrate', '--apply');
    expect(blocked.code).toBe(0);
    expect(blocked.err).toContain('a/b');
    expect(blocked.err).toContain('--rename');
    expect(tree(home)).toEqual(before);
    expect(json(run('migrate', '--json'))).toMatchObject({ status: 'blocked' });
    run('migrate', '--apply', '--rename', 'a/b=ab');
    expect(Object.keys(readWorkbench(workbenchPath(home))!.scenes).sort()).toEqual(['ab', 'general']);
  });
});

describe('migrate --rollback', () => {
  it('没有迁移记录：没有可回退的内容', () => {
    const { run } = setup('basic');
    expect(json(run('migrate', '--rollback', '--json'))).toMatchObject({ status: 'nothing' });
  });

  it('预览零写入；--apply 后配置与投影记录逐字节复原、新建的配置删除、共享文件改名保留、视图与投影文件不动', () => {
    const { home, run } = setup('unconfigured');
    const cfgBefore = tree(home, inConfig);
    run('migrate', '--apply');
    expect(readAgentConfig(cfgFile(home, 'claude-code')).kind).toBe('v2');
    const outside = tree(home, outsideConfig);
    const mid = tree(home);
    const preview = run('migrate', '--rollback');
    expect(tree(home)).toEqual(mid);
    expect(preview.out).toContain('不会带回');
    expect(preview.out).toContain('skills migrate --rollback --apply');
    const r = run('migrate', '--rollback', '--apply');
    expect(r.code).toBe(0);
    const after = tree(home, inConfig);
    const kept = Object.keys(after).filter((k) => !k.includes('.pre-scene-model.') && !k.includes('workbench.'));
    expect(Object.fromEntries(kept.map((k) => [k, after[k]]))).toEqual(cfgBefore);
    expect(existsSync(cfgFile(home, 'claude-code'))).toBe(false);
    expect(existsSync(workbenchPath(home))).toBe(false);
    expect(readdirSync(dirname(workbenchPath(home))).some((n) => n.startsWith('workbench.toml.rolled-back.'))).toBe(true);
    expect(tree(home, outsideConfig)).toEqual(outside);
    expect(json(run('migrate', '--rollback', '--json'))).toMatchObject({ status: 'nothing' });
  });

  it('harness 改名的投影记录随回退复原', () => {
    const { home, run } = setup('harness');
    const lock = buildContext({ agent: 'claude-code', home, env: sandboxEnv(home) }).paths.harnessLockFile;
    const original = readFileSync(lock, 'base64');
    run('migrate', '--apply');
    expect(readFileSync(lock, 'base64')).not.toBe(original);
    run('migrate', '--rollback', '--apply');
    expect(readFileSync(lock, 'base64')).toBe(original);
  });

  it('迁移 → 新模型下改动 → 回退：配置回到迁移前，迁移后的改动留在改名的共享文件里', () => {
    const { home, run } = setup('multi-diff');
    const before = tree(home, inConfig);
    run('migrate', '--apply');
    updateWorkbench(workbenchPath(home), (wb) => void (wb.scenes.later = emptyScene()));
    updateAgentSettings(cfgFile(home, 'codex'), { mode: 'strict' });
    run('migrate', '--rollback', '--apply');
    const after = tree(home, inConfig);
    for (const [k, v] of Object.entries(before)) expect(after[k], k).toBe(v);
    const rolled = readdirSync(dirname(workbenchPath(home))).find((n) => n.startsWith('workbench.toml.rolled-back.'))!;
    expect(readFileSync(join(dirname(workbenchPath(home)), rolled), 'utf8')).toContain('[scenes.later]');
  });
});

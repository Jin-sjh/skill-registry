// scene-model 任务 7.1：已有命令（why、store orphans、uninstall 的订阅检查、import、install、init）改读新模型。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadLegacyView, readAgentConfig } from '../src/scenes/agent-config.js';
import { writeAgentConfigV2 } from '../src/scenes/load.js';
import { updateWorkbench } from '../src/scenes/store.js';
import { readWorkbench, workbenchPath } from '../src/scenes/workbench.js';
import { buildContext } from '../src/sdk/context.js';
import { whyInventory } from '../src/service/inventory.js';
import { uninstallSkill } from '../src/service/lifecycle.js';
import { findOrphans } from '../src/service/orphans.js';
import { sharedAgents } from '../src/service/shared-agents.js';
import { cli, cliAsync } from './_cli.js';
import { skillMd } from './_zip.js';
import { FIXTURES, buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';
import type { FixtureName } from './fixtures/scene-legacy/build.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const ids = (skills: Array<{ name: string; version: string }>): string[] => skills.map((s) => `${s.name}@${s.version}`).sort();

// why、孤立版本、uninstall 的订阅检查三项结论（只看订阅者，不看来源文件）
function conclusions(home: string, project: string, agents: string[]) {
  const out: Record<string, unknown> = {};
  for (const agent of agents) {
    const ctx = buildContext({ agent, home, env: sandboxEnv(home, agent), projectRoot: project });
    const registry = sharedAgents(ctx).skills;
    out[agent] = {
      orphans: ids(findOrphans(ctx)),
      why: Object.fromEntries(
        [...new Set(registry.map((s) => s.name))].sort().map((name) => {
          const r = whyInventory(ctx, name);
          return [name, r.status === 'ok' ? r.subscriptions.map((s) => `${s.owner}|${s.kind}|${s.scene}|${s.version}`).sort() : []];
        }),
      ),
      uninstall: Object.fromEntries(
        registry.map((s) => {
          const r = uninstallSkill(ctx, { target: `${s.name}@${s.version}`, apply: false });
          return [`${s.name}@${s.version}`, 'subscribers' in r ? r.subscribers.map((x) => `${x.agent ?? '-'}|${x.scope}|${x.scene}`).sort() : [r.status]];
        }),
      ),
    };
  }
  return out;
}

function fixture(name: FixtureName) {
  const home = mkdtempSync(join(tmpdir(), 'inv-'));
  dirs.push(home);
  const fx = buildFixture(name, home);
  const run = (agent: string, ...args: string[]) => cli(args, { home, cwd: fx.project, env: sandboxEnv(home, agent) });
  return { home, fx, run };
}

// 迁移把 harness 变成场景、为悬空的 active_scene 建出显式场景（design D3）：这些新场景带来的订阅者是预期的，
// 去掉后与迁移前相同；孤立版本只会因此减少（悬空场景在旧模型里按空订阅选中全部，旧结论漏算了它）。
type Conclusions = Record<string, { orphans: string[]; why: Record<string, string[]>; uninstall: Record<string, string[]> }>;
// 迁移前没有配置文件的 Agent（旧的汇总跳过它，迁移后有了配置才计入）同样排除。
function withoutScenes(c: Conclusions, created: Set<string>, newAgents: Set<string>): Conclusions {
  const keep = (xs: string[]) => xs.filter((x) => !created.has(x.split('|')[2]) && !newAgents.has(x.split('|')[0]));
  return Object.fromEntries(
    Object.entries(c).map(([agent, v]) => [
      agent,
      {
        orphans: [],
        why: Object.fromEntries(Object.entries(v.why).map(([k, xs]) => [k, keep(xs)])),
        uninstall: Object.fromEntries(Object.entries(v.uninstall).map(([k, xs]) => [k, xs.length === 1 && !xs[0].includes('|') ? xs : keep(xs)])),
      },
    ]),
  );
}

describe('迁移前后结论一致（C0 夹具）', () => {
  it.each(FIXTURES)('%s', (name) => {
    const { home, fx, run } = fixture(name);
    const before = conclusions(home, fx.project, fx.agents) as Conclusions;
    const newAgents = new Set(
      ['workbuddy', 'codebuddy', 'claude-code', 'codex'].filter((a) => !existsSync(buildContext({ agent: a, home, env: sandboxEnv(home, a) }).paths.configFile)),
    );
    const oldScenes = new Set(
      fx.agents.flatMap((a) => Object.keys(loadLegacyView(home, buildContext({ agent: a, home, env: sandboxEnv(home, a) }).paths.configFile).scenes)),
    );
    expect(run(fx.agents[0], 'migrate', '--apply').code).toBe(0);
    const created = new Set(Object.keys(readWorkbench(workbenchPath(home))!.scenes).filter((s) => !oldScenes.has(s)));
    const after = conclusions(home, fx.project, fx.agents) as Conclusions;
    expect(withoutScenes(after, created, newAgents)).toEqual(withoutScenes(before, created, newAgents));
    for (const a of fx.agents) {
      expect(after[a].orphans.every((o) => before[a].orphans.includes(o)), `${a} 孤立版本只减不增`).toBe(true);
      if (!created.size && !newAgents.size) expect(after[a].orphans).toEqual(before[a].orphans);
    }
  });
});

describe('新模型下的已有命令', () => {
  function migrated() {
    const t = fixture('multi-diff');
    expect(t.run('claude-code', 'migrate', '--apply').code).toBe(0);
    const ctx = (agent = 'claude-code') => buildContext({ agent, home: t.home, env: sandboxEnv(t.home, agent), projectRoot: t.fx.project });
    return { ...t, ctx };
  }

  it('why：来源配置是共享场景文件，或覆盖所在的 Agent 配置；不再有隐式订阅', () => {
    const t = migrated();
    const r = whyInventory(t.ctx(), 'demo-alpha');
    if (r.status !== 'ok') throw new Error(r.status);
    const by = (owner: string, scene: string) => r.subscriptions.find((s) => s.owner === owner && s.scene === scene)!;
    expect(by('workbuddy', 'work').configFile).toBe(workbenchPath(t.home));
    // claude-code 的 work 是覆盖（迁移时与共享定义不同）
    expect(by('claude-code', 'work').configFile).toBe(t.ctx().paths.configFile);
    expect(r.subscriptions.every((s) => !s.implicit)).toBe(true);
  });

  it('空订阅不算：孤立版本与卸载检查按共享定义套覆盖', () => {
    const t = migrated();
    updateWorkbench(workbenchPath(t.home), (w) => {
      for (const s of Object.values(w.scenes)) s.skills = [];
    });
    for (const agent of ['workbuddy', 'codex']) {
      const c = t.ctx(agent);
      const f = readAgentConfig(c.paths.configFile);
      if (f.kind !== 'v2') throw new Error('未迁移');
      writeAgentConfigV2(c.paths.configFile, { ...f.config, overrides: {} });
    }
    // 只剩 claude-code 对 work 的覆盖订阅 demo-alpha
    expect(ids(findOrphans(t.ctx()))).toEqual(['demo-beta@1.0.0', 'demo-gamma@1.0.0']);
    const r = uninstallSkill(t.ctx(), { target: 'demo-alpha@1.0.0', apply: false });
    expect('subscribers' in r && r.subscribers.map((s) => `${s.agent}|${s.scene}`)).toEqual(['claude-code|work']);
    expect(uninstallSkill(t.ctx(), { target: 'demo-beta@1.0.0', apply: false }).status).not.toBe('subscribed');
  });

  it('import --apply 把导入的技能加入 general', () => {
    const t = migrated();
    const view = t.ctx().paths.viewDir;
    mkdirSync(join(view, 'hand-made'), { recursive: true });
    writeFileSync(join(view, 'hand-made', 'SKILL.md'), skillMd('hand-made', '2.0.0'));
    expect(t.run('claude-code', 'import', '--apply').code).toBe(0);
    expect(readWorkbench(workbenchPath(t.home))!.scenes.general.skills).toContain('hand-made');
    // 预览不改
    mkdirSync(join(view, 'other'), { recursive: true });
    writeFileSync(join(view, 'other', 'SKILL.md'), skillMd('other'));
    t.run('claude-code', 'import');
    expect(readWorkbench(workbenchPath(t.home))!.scenes.general.skills).not.toContain('other');
  });

  it('install --apply 不订阅，结果提示 skills add', async () => {
    const t = migrated();
    const src = join(t.home, 'src-skill');
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, 'SKILL.md'), skillMd('fresh'));
    const before = readFileSync(workbenchPath(t.home), 'utf8');
    const r = await cliAsync(['install', src, '--apply'], { home: t.home, cwd: t.home, env: sandboxEnv(t.home, 'claude-code') });
    expect(r.out).toContain('skills add');
    expect(readFileSync(workbenchPath(t.home), 'utf8')).toBe(before);
  });

  it('init 在已迁移时纳入新检测到的 Agent，写出新结构', () => {
    const t = migrated();
    mkdirSync(join(t.home, '.codebuddy'), { recursive: true });
    const cb = t.ctx('codebuddy');
    expect(readAgentConfig(cb.paths.configFile).kind).toBe('missing');
    expect(t.run('codebuddy', 'init').code).toBe(0);
    expect(readAgentConfig(cb.paths.configFile).kind).toBe('v2');
  });
});

// scene-model 任务 3.2：迁移核对（design D3 第 8 步）。迁移后用新解析得到的结果必须与迁移前（旧解析、1.2 的快照）相同。
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { checkPlan, collectMigrationInput, planMigration, verifyMigration } from '../src/scenes/migrate.js';
import type { MigrationInput, MigrationPlan } from '../src/scenes/migrate.js';
import { FIXTURES, buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';
import type { FixtureName } from './fixtures/scene-legacy/build.js';
import { legacySnapshot } from './fixtures/scene-legacy/snapshot.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function setup(name: FixtureName): { input: MigrationInput; plan: MigrationPlan; home: string; project: string; agents: string[] } {
  const home = mkdtempSync(join(tmpdir(), 'mv-'));
  dirs.push(home);
  const fx = buildFixture(name, home);
  const input = collectMigrationInput({ home, env: sandboxEnv(home), platform: process.platform, projectRoot: fx.project });
  const plan = planMigration(input);
  if ('blocked' in plan) throw new Error('阻塞');
  return { input, plan, home, project: fx.project, agents: fx.agents };
}

describe('迁移核对：每个夹具迁移后与旧行为快照相同', () => {
  it.each(FIXTURES)('%s', (name) => {
    const { input, plan, home, project, agents } = setup(name);
    const v = verifyMigration(input, plan);
    expect(v.diffs).toEqual([]);
    const snap = legacySnapshot(home, project, agents) as Record<string, any>;
    for (const agent of agents) {
      const after = v.agents.find((a) => a.agent === agent)!.after;
      expect(after.global, `${agent} 全局`).toEqual(snap[agent].global);
      expect(after.project, `${agent} 项目`).toEqual(snap[agent].project);
      if (snap[agent].projected?.mcp) {
        expect(after.projection?.mcp, `${agent} MCP 条目`).toEqual(snap[agent].projected.mcp);
        expect(after.projection?.model ?? null, `${agent} 模型`).toEqual(snap[agent].projected.model);
      }
    }
    expect(checkPlan(input, plan)).toBe(plan);
  });
});

describe('迁移核对：不等价的计划被阻止', () => {
  it('共享场景的技能被改动：报告全局集合的差异', () => {
    const { input, plan } = setup('basic');
    plan.workbench.scenes.general.skills = ['demo-alpha'];
    const v = verifyMigration(input, plan);
    expect(v.diffs).toEqual([
      expect.objectContaining({ agent: 'workbuddy', item: 'global', before: ['demo-alpha@1.0.0', 'demo-beta@1.0.0', 'demo-gamma@1.0.0'], after: ['demo-alpha@1.0.0'] }),
    ]);
    const r = checkPlan(input, plan);
    expect(r).toMatchObject({ blocked: true });
    expect('blocked' in r && r.reasons[0].reason).toContain('global');
  });

  it('MCP 定义被改动：报告目标文件条目的差异', () => {
    const { input, plan } = setup('mcp-conflict');
    plan.workbench.mcp['search@claude-code'].command = 'changed';
    const v = verifyMigration(input, plan);
    expect(v.diffs.map((d) => `${d.agent}:${d.item}`)).toEqual(['claude-code:mcp']);
  });

  it('模型覆盖丢失：报告模型的差异', () => {
    const { input, plan } = setup('harness');
    plan.agents[0].config.overrides = {};
    expect(verifyMigration(input, plan).diffs.map((d) => `${d.agent}:${d.item}`)).toEqual(['claude-code:model']);
  });

  it('项目追加的键被改动（当前场景改名）：报告项目集合的差异', () => {
    const { input, plan } = setup('project');
    plan.workbench.scenes.renamed = plan.workbench.scenes.work;
    plan.agents[0].config.active_scene = 'renamed';
    expect(verifyMigration(input, plan).diffs.map((d) => `${d.agent}:${d.item}`)).toEqual(['claude-code:project']);
  });
});

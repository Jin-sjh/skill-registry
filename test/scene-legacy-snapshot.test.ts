// scene-model C0（任务 1.2）：旧行为快照，作为迁移核对（任务 3.2）与已有命令结论对比（任务 7.1）的参照。
// 对每个夹具、每个参与的 Agent，用改动前的代码记录：全局与项目生效集合、harness 投影在目标文件里的受管条目与模型、
// 各 harness 的定义、孤立版本、why 的订阅来源、uninstall 的订阅检查。路径中的沙箱主目录替换为 <HOME>。
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { currentMcpDigest, currentModelDigest } from '../src/harness.js';
import { readHarnessLock } from '../src/lock.js';
import { buildContext } from '../src/sdk/context.js';
import { computeContext } from '../src/service/context.js';
import { whyInventory } from '../src/service/inventory.js';
import { uninstallSkill } from '../src/service/lifecycle.js';
import { findOrphans } from '../src/service/orphans.js';
import { sharedAgents } from '../src/service/shared-agents.js';
import { FIXTURES, buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const ids = (skills: Array<{ name: string; version: string }>): string[] => skills.map((s) => `${s.name}@${s.version}`).sort();

function projection(file: string | undefined, managed: string[]): Record<string, unknown> | undefined {
  if (!file || !existsSync(file)) return undefined;
  const json = JSON.parse(readFileSync(file, 'utf8')) as { mcpServers?: Record<string, unknown> };
  return Object.fromEntries(managed.map((n) => [n, json.mcpServers?.[n] ?? null]));
}

export function legacySnapshot(home: string, project: string, agents: string[]): unknown {
  const norm = (v: unknown): unknown =>
    JSON.parse(JSON.stringify(v ?? null).split(JSON.stringify(home).slice(1, -1)).join('<HOME>').replace(/\\\\/g, '/'));
  const out: Record<string, unknown> = {};
  for (const agent of agents) {
    const ctx = buildContext({ agent, home, env: sandboxEnv(home, agent), projectRoot: project });
    const cfg = loadConfig(ctx.paths.configFile);
    const res = computeContext(ctx, cfg, { withSource: false });
    const lock = readHarnessLock(ctx.paths.harnessLockFile);
    const mc = ctx.profile.modelConfig;
    const registry = sharedAgents(ctx).skills;
    out[agent] = norm({
      activeScene: cfg.active_scene,
      activeHarness: cfg.active_harness ?? null,
      global: ids(res.globalSkills),
      project: ids(res.projectSkills),
      projected: lock
        ? {
            harness: lock.harness,
            mcpFile: lock.mcpFile ?? null,
            mcp: projection(lock.mcpFile, lock.managedMcp),
            mcpDigest: lock.mcpFile ? currentMcpDigest(lock.mcpFile, lock.managedMcp) ?? null : null,
            modelFile: lock.modelFile ?? null,
            model: lock.model ?? null,
            modelDigest: lock.modelFile && mc && lock.model ? currentModelDigest(lock.modelFile, mc, lock.model) ?? null : null,
          }
        : null,
      harnesses: Object.fromEntries(
        Object.entries(cfg.harnesses ?? {}).map(([n, h]) => [n, { scene: h.scene, model: h.model ?? null, mcp: h.mcp.map((m) => cfg.mcp?.[m] ?? null) }]),
      ),
      orphans: ids(findOrphans(ctx)),
      why: Object.fromEntries(
        [...new Set(registry.map((s) => s.name))].sort().map((name) => {
          const r = whyInventory(ctx, name);
          const subs = r.status === 'ok' ? r.subscriptions.map((s) => `${s.owner}|${s.kind}|${s.scene}|${s.version}`).sort() : [];
          return [name, subs];
        }),
      ),
      uninstall: Object.fromEntries(
        registry.map((s) => {
          const r = uninstallSkill(ctx, { target: `${s.name}@${s.version}`, apply: false });
          const subs = 'subscribers' in r ? r.subscribers.map((x) => `${x.agent ?? '-'}|${x.scope}|${x.scene}`).sort() : [r.status];
          return [`${s.name}@${s.version}`, subs];
        }),
      ),
    });
  }
  return out;
}

describe('scene-legacy 旧行为快照', () => {
  it.each(FIXTURES)('%s', (name) => {
    const home = mkdtempSync(join(tmpdir(), 'sl-'));
    dirs.push(home);
    const fx = buildFixture(name, home);
    expect(legacySnapshot(home, fx.project, fx.agents)).toMatchSnapshot();
  });
});

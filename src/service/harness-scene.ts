// harness 命令作为过期别名（scene-model 任务 7.3，design D12 与 harness 分组）：已有共享场景文件时，
// harness 的每个方法改为对场景的封装。名字先经 harness_aliases（迁移时的改名记录）查找。
import { pruneBackups } from '../backups/retention.js';
import { harnessRestore } from '../harness.js';
import { readProjectionLock } from '../lock.js';
import { loadSceneModel } from '../scenes/model.js';
import type { SceneModelState } from '../scenes/model.js';
import { agentEffective } from '../scenes/model.js';
import { mutateSceneModel } from '../scenes/model-write.js';
import { resolveModel } from '../scenes/tiers.js';
import type { AgentContext } from '../sdk/context.js';
import type { FileResult } from '../projection/target.js';
import { hasProjectConfig } from './context.js';
import type { AddHarnessMcpResult, HarnessListResult } from './harness-admin.js';
import type { HarnessStep, RestoreHarnessResult } from './harness.js';
import { migrationGate } from './migration.js';
import { sceneAdd, sceneAddMcp, sceneRemove, sceneRemoveMcp } from './scenes.js';
import { projectScene } from './subscriptions.js';
import { syncScene } from './sync.js';

export const HARNESS_DEPRECATED = 'harness 已并入场景，harness 命令已过期：改用 skills use <场景>、skills scene …（本命令仍可用）';

const env = (ctx: AgentContext) => ({ home: ctx.home, env: ctx.env, platform: ctx.platform });
const aliasOf = (m: SceneModelState, name: string): string => m.workbench.harnessAliases[name] ?? name;

function readModel(ctx: AgentContext, command: string): SceneModelState {
  return migrationGate(ctx, command).model ?? loadSceneModel(env(ctx));
}

export function listHarnessScenes(ctx: AgentContext): HarnessListResult {
  const m = readModel(ctx, 'harness list');
  const agent = m.agents[ctx.adapter.name];
  return {
    active: agent?.config.active_scene ?? null,
    harnesses: Object.keys(m.workbench.scenes).map((name) => {
      const eff = agentEffective(m, ctx.adapter.name, name);
      const r = resolveModel({ model: eff?.model, agent: ctx.adapter.name, tierPreset: agent?.config.tier_preset, userPresets: m.workbench.tierPresets });
      return { name, scene: name, mcp: eff?.mcp ?? [], model: r.kind === 'name' ? r.name : null };
    }),
  };
}

export type HarnessSceneStep = HarnessStep | { kind: 'projection'; results: FileResult[]; warnings: string[] };

// 单 Agent 激活：不收窄视图（prune=false）；投影目标沿用旧规则（当前项目有 .skills.toml 写项目级，否则用户级）；
// 只在场景有 MCP 或模型时投影（旧 harness use 的行为）。
export function useHarnessScene(
  ctx: AgentContext,
  name: string,
  opts: { dryRun: boolean; onStep?: (s: HarnessSceneStep) => void },
): { status: 'missing' } | { status: 'migration-required' } | { status: 'ok'; scene: string } {
  const emit = opts.onStep ?? (() => {});
  const g = migrationGate(ctx, 'harness use', { dryRun: opts.dryRun });
  if (g.status === 'migration-required') return { status: 'migration-required' };
  const m0 = g.model ?? loadSceneModel(env(ctx));
  const scene = aliasOf(m0, name);
  if (!m0.workbench.scenes[scene]) return { status: 'missing' };
  if (!opts.dryRun) {
    mutateSceneModel(env(ctx), (m) => {
      const a = m.agents[ctx.adapter.name];
      if (a) a.config.active_scene = scene;
    });
  }
  emit({ kind: 'scene', harness: name, scene, dryRun: opts.dryRun, sceneMissing: false });
  emit({ kind: 'sync', result: syncScene(ctx, { prune: false, dryRun: opts.dryRun }), dryRun: opts.dryRun });
  const m = loadSceneModel(env(ctx));
  const eff = agentEffective(m, ctx.adapter.name, scene);
  if (eff && (eff.mcp.length || eff.model)) {
    const root = ctx.projectRoot && hasProjectConfig(ctx.projectRoot) ? ctx.projectRoot : undefined;
    const p = projectScene(ctx, m, scene, { dryRun: opts.dryRun, root });
    emit({ kind: 'projection', results: p.projection, warnings: p.warnings });
  }
  if (!opts.dryRun) pruneBackups(ctx);
  return { status: 'ok', scene };
}

// 恢复该场景（经别名）在投影记录里的每个目标文件的备份。
export function restoreHarnessScene(ctx: AgentContext, name: string): RestoreHarnessResult {
  let lock: ReturnType<typeof readProjectionLock>;
  try {
    lock = readProjectionLock(ctx.paths.harnessLockFile);
  } catch (e) {
    return { status: 'lock-error', message: e instanceof Error ? e.message : String(e) };
  }
  const scene = aliasOf(loadSceneModel(env(ctx)), name);
  const targets = (lock?.targets ?? []).filter((t) => t.scene === scene || t.scene === name);
  if (!targets.length) return { status: 'not-found' };
  const restoredFiles = targets.filter((t) => t.backup).map((t) => harnessRestore(t.backup!, t.file));
  return { status: 'ok', restoredFiles, restored: restoredFiles.length > 0, projectionFiles: targets.map((t) => t.file) };
}

export type HarnessSceneAddResult = { status: 'duplicate' } | { status: 'ok'; scene: string; ignoredScene?: string } | { status: string; [k: string]: unknown };

export function addHarnessScene(ctx: AgentContext, name: string, scene?: string): HarnessSceneAddResult {
  const r = sceneAdd(ctx, name);
  if (r.status === 'scene-exists') return { status: 'duplicate' };
  if (r.status !== 'ok') return r;
  return { status: 'ok', scene: name, ...(scene !== undefined ? { ignoredScene: scene } : {}) };
}

export type HarnessSceneEditResult = { status: 'missing' } | { status: 'ok' } | { status: 'deprecated' } | { status: string; [k: string]: unknown };

const edit = (r: { status: string }): HarnessSceneEditResult => (r.status === 'scene-missing' ? { status: 'missing' } : r.status === 'ok' ? { status: 'ok' } : r);

export function removeHarnessScene(ctx: AgentContext, name: string): HarnessSceneEditResult {
  return edit(sceneRemove(ctx, name));
}

// 旧 harness 的模型是按 Agent 的：写成当前 Agent 对该场景的覆盖 model.name（与迁移相同）。
export function setHarnessSceneModel(ctx: AgentContext, name: string, model: string): HarnessSceneEditResult {
  if (migrationGate(ctx, 'harness set-model').status === 'migration-required') return { status: 'migration-required' };
  const m0 = loadSceneModel(env(ctx));
  const scene = aliasOf(m0, name);
  if (!m0.workbench.scenes[scene]) return { status: 'missing' };
  if (!m0.agents[ctx.adapter.name]) return { status: 'agent-not-migrated', agent: ctx.adapter.name };
  mutateSceneModel(env(ctx), (m) => {
    const c = m.agents[ctx.adapter.name].config;
    c.overrides[scene] = { ...c.overrides[scene], model: { name: model } };
  });
  return { status: 'ok' };
}

export function addHarnessSceneMcp(ctx: AgentContext, name: string, mcp: string): AddHarnessMcpResult | HarnessSceneEditResult {
  const scene = aliasOf(loadSceneModel(env(ctx)), name);
  const r = sceneAddMcp(ctx, scene, mcp);
  if (r.status === 'mcp-missing') return { status: 'undefined-mcp' };
  if (r.status === 'mcp-already') return { status: 'ok', unregistered: false };
  return r.status === 'ok' ? { status: 'ok', unregistered: false } : edit(r);
}

export function removeHarnessSceneMcp(ctx: AgentContext, name: string, mcp: string): HarnessSceneEditResult {
  const scene = aliasOf(loadSceneModel(env(ctx)), name);
  const r = sceneRemoveMcp(ctx, scene, mcp);
  return r.status === 'mcp-not-enabled' ? { status: 'ok' } : edit(r);
}

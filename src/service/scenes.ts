// scene 命令族（scene-model 任务 4.1，规格 scene-management）。
//
// 场景定义在共享场景文件里，对任一 Agent 修改（不带 --override）后其他 Agent 一样看到；
// --override 只改当前 Agent（client 的 Agent）的覆盖，覆盖按面整体替换。
// 写入前先在（内存）迁移结果上校验，失败时不迁移、不写任何文件；C3–C5 没有共享场景文件时返回 migration-required。
import { existsSync } from 'node:fs';
import { loadProjectConfig, projectConfigPath, saveProjectConfig } from '../config.js';
import type { AgentContext } from '../sdk/context.js';
import { validSceneName } from '../scenes/migrate.js';
import { agentEffective } from '../scenes/model.js';
import type { SceneModelState } from '../scenes/model.js';
import { mutateSceneModel } from '../scenes/model-write.js';
import { isTier, TIERS } from '../scenes/workbench.js';
import type { SceneDef, SceneModel, Tier } from '../scenes/workbench.js';
import { migrationGate } from './migration.js';

export const RESERVED_FACETS = ['instructions', 'knowledge', 'env', 'commands', 'permissions'] as const;

type Fail =
  | { status: 'migration-required' }
  | { status: 'invalid-name'; name: string }
  | { status: 'scene-missing'; scene: string }
  | { status: 'scene-exists'; scene: string }
  | { status: 'general-protected' }
  | { status: 'in-use'; scene: string; agents: string[]; projects: string[] }
  | { status: 'invalid-tier'; tier: string; tiers: readonly string[] }
  | { status: 'mcp-missing'; mcp: string }
  | { status: 'mcp-already'; scene: string; mcp: string }
  | { status: 'mcp-not-enabled'; scene: string; mcp: string }
  | { status: 'agent-not-migrated'; agent: string };

export type SceneWriteResult<T> = ({ status: 'ok' } & T) | Fail;

const env = (ctx: AgentContext) => ({ home: ctx.home, env: ctx.env, platform: ctx.platform });

class Abort {
  constructor(readonly fail: Fail) {}
}

// 公共写入流程：gate（在内存模型上校验）→ 持锁重新加载并再次校验 → 修改。
function sceneWrite<T>(
  ctx: AgentContext,
  command: string,
  check: (m: SceneModelState) => Fail | undefined,
  apply: (m: SceneModelState) => T,
): SceneWriteResult<T> {
  try {
    const g = migrationGate(ctx, command, {}, (_view, m) => {
      const f = check(m);
      if (f) throw new Abort(f);
    });
    if (g.status === 'migration-required') return { status: 'migration-required' };
    return mutateSceneModel(env(ctx), (m) => {
      const f = check(m);
      if (f) throw new Abort(f);
      return { status: 'ok' as const, ...apply(m) };
    });
  } catch (e) {
    if (e instanceof Abort) return e.fail;
    throw e;
  }
}

function readModel(ctx: AgentContext, command: string): { model: SceneModelState; notice?: string } {
  const g = migrationGate(ctx, command);
  return { model: g.model!, notice: g.notice };
}

// ---- 已登记项目的引用 ----

function registeredProjects(m: SceneModelState): Array<{ path: string; pinned?: string; keys: string[] }> {
  return m.workbench.projects
    .filter((p) => existsSync(projectConfigPath(p.path)))
    .map((p) => {
      try {
        const cfg = loadProjectConfig(p.path);
        return { path: p.path, pinned: cfg.scene, keys: Object.keys(cfg.scenes) };
      } catch {
        return { path: p.path, keys: [] };
      }
    });
}

// ---- 只读 ----

export interface SceneListEntry {
  name: string;
  skills: string[];
  mcp: string[];
  model?: SceneModel;
  activeFor: string[]; // 以它为当前场景的 Agent
  overriddenBy: string[]; // 对它有覆盖的 Agent
}

export interface SceneListResult {
  status: 'ok';
  active?: string; // 本 Agent 的当前场景
  scenes: SceneListEntry[];
  notice?: string;
}

export function sceneList(ctx: AgentContext): SceneListResult {
  const { model: m, notice } = readModel(ctx, 'scene list');
  const agents = Object.values(m.agents);
  const scenes = Object.entries(m.workbench.scenes).map(([name, def]) => ({
    name,
    skills: def.skills,
    mcp: def.mcp,
    ...(def.model ? { model: def.model } : {}),
    activeFor: agents.filter((a) => a.config.active_scene === name).map((a) => a.agent),
    overriddenBy: agents.filter((a) => a.config.overrides[name]).map((a) => a.agent),
  }));
  return { status: 'ok', active: m.agents[ctx.adapter.name]?.config.active_scene, scenes, ...(notice ? { notice } : {}) };
}

export type SceneShowResult =
  | {
      status: 'ok';
      name: string;
      shared: { skills: string[]; mcp: string[]; model?: SceneModel };
      effective?: { skills: string[]; mcp: string[]; model?: SceneModel }; // 本 Agent 的生效内容
      overrides: Record<string, { skills?: string[]; mcp?: string[]; model?: SceneModel }>;
      reserved: Array<{ facet: string; present: boolean; implemented: false }>;
      notice?: string;
    }
  | { status: 'scene-missing'; scene: string };

export function sceneShow(ctx: AgentContext, name: string): SceneShowResult {
  const { model: m, notice } = readModel(ctx, 'scene show');
  const def = m.workbench.scenes[name];
  if (!def) return { status: 'scene-missing', scene: name };
  const overrides: Record<string, { skills?: string[]; mcp?: string[]; model?: SceneModel }> = {};
  for (const a of Object.values(m.agents)) if (a.config.overrides[name]) overrides[a.agent] = a.config.overrides[name];
  const eff = m.agents[ctx.adapter.name] ? agentEffective(m, ctx.adapter.name, name) : undefined;
  return {
    status: 'ok',
    name,
    shared: { skills: def.skills, mcp: def.mcp, ...(def.model ? { model: def.model } : {}) },
    ...(eff ? { effective: eff } : {}),
    overrides,
    reserved: RESERVED_FACETS.map((facet) => ({ facet, present: facet in def.extra, implemented: false as const })),
    ...(notice ? { notice } : {}),
  };
}

// ---- 写入 ----

const missing = (m: SceneModelState, name: string): Fail | undefined =>
  m.workbench.scenes[name] ? undefined : { status: 'scene-missing', scene: name };

export function sceneAdd(ctx: AgentContext, name: string, opts: { from?: string } = {}): SceneWriteResult<{ scene: string; from?: string }> {
  return sceneWrite(
    ctx,
    'scene add',
    (m) => {
      if (!validSceneName(name)) return { status: 'invalid-name', name };
      if (m.workbench.scenes[name]) return { status: 'scene-exists', scene: name };
      return opts.from !== undefined ? missing(m, opts.from) : undefined;
    },
    (m) => {
      const src = opts.from !== undefined ? m.workbench.scenes[opts.from] : undefined;
      // --from 只复制共享定义（含预留面），不复制任何 Agent 的覆盖
      m.workbench.scenes[name] = src ? (structuredClone(src) as SceneDef) : { skills: [], mcp: [], extra: {} };
      return { scene: name, ...(opts.from !== undefined ? { from: opts.from } : {}) };
    },
  );
}

function references(m: SceneModelState, name: string): { agents: string[]; projects: string[] } {
  return {
    agents: Object.values(m.agents)
      .filter((a) => a.config.active_scene === name)
      .map((a) => a.agent),
    projects: registeredProjects(m)
      .filter((p) => p.pinned === name)
      .map((p) => p.path),
  };
}

export function sceneRemove(ctx: AgentContext, name: string): SceneWriteResult<{ scene: string }> {
  return sceneWrite(
    ctx,
    'scene remove',
    (m) => {
      if (name === 'general') return { status: 'general-protected' };
      const f = missing(m, name);
      if (f) return f;
      const refs = references(m, name);
      return refs.agents.length || refs.projects.length ? { status: 'in-use', scene: name, ...refs } : undefined;
    },
    (m) => {
      delete m.workbench.scenes[name];
      for (const a of Object.values(m.agents)) delete a.config.overrides[name];
      return { scene: name };
    },
  );
}

export function sceneRename(
  ctx: AgentContext,
  from: string,
  to: string,
): SceneWriteResult<{ from: string; to: string; agents: string[]; projects: string[] }> {
  return sceneWrite(
    ctx,
    'scene rename',
    (m) => {
      if (from === 'general' || to === 'general') return { status: 'general-protected' };
      if (!validSceneName(to)) return { status: 'invalid-name', name: to };
      const f = missing(m, from);
      if (f) return f;
      return m.workbench.scenes[to] ? { status: 'scene-exists', scene: to } : undefined;
    },
    (m) => {
      // 保持场景在文件里的位置
      m.workbench.scenes = Object.fromEntries(Object.entries(m.workbench.scenes).map(([k, v]) => [k === from ? to : k, v]));
      const agents: string[] = [];
      for (const a of Object.values(m.agents)) {
        let touched = false;
        if (a.config.active_scene === from) {
          a.config.active_scene = to;
          touched = true;
        }
        if (a.config.overrides[from]) {
          a.config.overrides = Object.fromEntries(Object.entries(a.config.overrides).map(([k, v]) => [k === from ? to : k, v]));
          touched = true;
        }
        if (touched) agents.push(a.agent);
      }
      for (const [alias, target] of Object.entries(m.workbench.harnessAliases)) if (target === from) m.workbench.harnessAliases[alias] = to;
      const projects: string[] = [];
      for (const p of registeredProjects(m)) {
        if (p.pinned !== from && !p.keys.includes(from)) continue;
        const cfg = loadProjectConfig(p.path);
        if (cfg.scene === from) cfg.scene = to;
        cfg.scenes = Object.fromEntries(Object.entries(cfg.scenes).map(([k, v]) => [k === from ? to : k, v]));
        saveProjectConfig(p.path, cfg);
        projects.push(p.path);
      }
      return { from, to, agents, projects };
    },
  );
}

// --override 需要本 Agent 已在新模型里。
const overrideTarget = (ctx: AgentContext, m: SceneModelState): Fail | undefined =>
  m.agents[ctx.adapter.name] ? undefined : { status: 'agent-not-migrated', agent: ctx.adapter.name };

export function sceneSetModel(
  ctx: AgentContext,
  name: string,
  opts: { tier: string; override?: boolean },
): SceneWriteResult<{ scene: string; tier: Tier; override: boolean }> {
  return sceneWrite(
    ctx,
    'scene set-model',
    (m) => {
      if (!isTier(opts.tier)) return { status: 'invalid-tier', tier: opts.tier, tiers: TIERS };
      return missing(m, name) ?? (opts.override ? overrideTarget(ctx, m) : undefined);
    },
    (m) => {
      const tier = opts.tier as Tier;
      if (opts.override) {
        const c = m.agents[ctx.adapter.name].config;
        c.overrides[name] = { ...c.overrides[name], model: { tier } };
      } else m.workbench.scenes[name].model = { tier };
      return { scene: name, tier, override: Boolean(opts.override) };
    },
  );
}

function editMcp(ctx: AgentContext, name: string, mcp: string, add: boolean, override?: boolean) {
  const list = (m: SceneModelState): string[] =>
    override ? (agentEffective(m, ctx.adapter.name, name)?.mcp ?? []) : (m.workbench.scenes[name]?.mcp ?? []);
  return sceneWrite<{ scene: string; mcp: string[]; override: boolean }>(
    ctx,
    add ? 'scene add-mcp' : 'scene remove-mcp',
    (m) => {
      const f = missing(m, name) ?? (override ? overrideTarget(ctx, m) : undefined);
      if (f) return f;
      if (add && !m.workbench.mcp[mcp]) return { status: 'mcp-missing', mcp };
      const has = list(m).includes(mcp);
      if (add && has) return { status: 'mcp-already', scene: name, mcp };
      if (!add && !has) return { status: 'mcp-not-enabled', scene: name, mcp };
      return undefined;
    },
    (m) => {
      const next = add ? [...list(m), mcp] : list(m).filter((x) => x !== mcp);
      if (override) {
        const c = m.agents[ctx.adapter.name].config;
        c.overrides[name] = { ...c.overrides[name], mcp: next };
      } else m.workbench.scenes[name].mcp = next;
      return { scene: name, mcp: next, override: Boolean(override) };
    },
  );
}

export const sceneAddMcp = (ctx: AgentContext, name: string, mcp: string, opts: { override?: boolean } = {}) =>
  editMcp(ctx, name, mcp, true, opts.override);
export const sceneRemoveMcp = (ctx: AgentContext, name: string, mcp: string, opts: { override?: boolean } = {}) =>
  editMcp(ctx, name, mcp, false, opts.override);

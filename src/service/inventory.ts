// 以注册表为主的清单（registry-foundation design D11，规格 skill-inventory）：
// 注册表里有哪些版本、从哪来、被哪些场景选中、在哪些 Agent 的视图里生效。只读。
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { allAdapters, toLegacyProfile } from '../adapters/load.js';
import { isInstalled } from '../agents/resolve.js';
import type { LinkState } from '../linking/status.js';
import { readSources } from '../registry/sources.js';
import type { SourceRecord } from '../registry/sources.js';
import { buildContext } from '../sdk/context.js';
import type { AgentContext } from '../sdk/context.js';
import { computeContext, readConfig, registryDirOf } from './context.js';
import { linksStatus } from './links.js';
import { sharedAgents } from './shared-agents.js';

export interface InventoryAgentState {
  agent: string; // 规范名
  scope: 'global' | 'project';
  state: LinkState;
  path: string; // 视图中的条目
}

export interface InventoryRow {
  name: string;
  version: string;
  dir: string;
  source: SourceRecord | null; // 没有来源记录（本变更之前入库）时为 null
  scenes: string[]; // 当前 Agent 的全局场景与当前项目的场景里，选中这个版本的场景名
  inActiveScene: boolean; // 在当前 Agent 的激活场景的解析结果里
  agents: InventoryAgentState[]; // 订阅了它的 Agent 及视图里的实际状态；没有订阅的 Agent 不出现
}

export type InventoryResult =
  | { status: 'unknown-agent'; agent: string; known: string[] }
  | { status: 'unknown-scene'; scene: string; scenes: string[] }
  | {
      status: 'ok';
      registry: string;
      agent: string; // 当前 Agent（规范名）
      activeScene: string;
      scene?: string; // --scene 过滤
      agents: string[]; // 列出生效情况的 Agent：检测到、且与当前 Agent 共用注册表
      rows: InventoryRow[];
      errors: string[]; // 某个 Agent 的订阅解析失败时的说明
    };

export interface InventoryOptions {
  scene?: string; // 只列该场景选中的版本
  agent?: string; // 只看该 Agent 的生效情况（别名与大小写归一化）
}

const keyOf = (s: { name: string; version: string }): string => `${s.name}@${s.version}`;

// 生效情况要看的 Agent 的上下文：检测到（视图所在的 Agent 目录存在）且与当前 Agent 共用注册表；点名时只看那一个。
export function inventoryAgents(ctx: AgentContext, only?: string): AgentContext[] | { unknown: string; known: string[] } {
  const adapters = allAdapters(ctx.home);
  const registry = registryDirOf(ctx);
  const same = (a: string, b: string): boolean =>
    ctx.platform === 'win32' ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b);
  const contextOf = (name: string): AgentContext =>
    name === ctx.adapter.name
      ? ctx
      : buildContext({ agent: name, projectRoot: ctx.projectRoot, home: ctx.home, env: ctx.env, platform: ctx.platform });
  if (only !== undefined) {
    const lower = only.toLowerCase();
    const hit = adapters.find((a) => a.name.toLowerCase() === lower || a.aliases.some((al) => al.toLowerCase() === lower));
    if (!hit) return { unknown: only, known: adapters.map((a) => a.name) };
    return [contextOf(hit.name)];
  }
  const detected = adapters.filter((a) => {
    try {
      return isInstalled(toLegacyProfile(a, ctx.home), { home: ctx.home, exists: existsSync });
    } catch {
      return false;
    }
  });
  return detected.map((a) => contextOf(a.name)).filter((c) => same(registryDirOf(c), registry));
}

// 各 Agent 视图里的实际状态，按 名@版本 归并。
export function agentStates(agents: AgentContext[]): { states: Map<string, InventoryAgentState[]>; errors: string[] } {
  const states = new Map<string, InventoryAgentState[]>();
  const errors: string[] = [];
  for (const agentCtx of agents) {
    for (const scope of ['global', 'project'] as const) {
      const status = linksStatus(agentCtx, scope);
      status.errors.forEach((e) => errors.push(`${agentCtx.adapter.name}: ${e}`));
      for (const e of status.entries) {
        const list = states.get(keyOf(e)) ?? [];
        list.push({ agent: agentCtx.adapter.name, scope, state: e.state, path: e.path });
        states.set(keyOf(e), list);
      }
      if (status.errors.length) break; // 解析失败对两个范围是同一条，不重复
    }
  }
  return { states, errors };
}

export function listInventory(ctx: AgentContext, opts: InventoryOptions = {}): InventoryResult {
  const agents = inventoryAgents(ctx, opts.agent);
  if (!Array.isArray(agents)) return { status: 'unknown-agent', agent: agents.unknown, known: agents.known };

  const shared = sharedAgents(ctx);
  const cfg = readConfig(ctx);
  const current = shared.agents[0];
  const sceneSets = new Map<string, Set<string>>();
  for (const s of [...current.scenes, ...(shared.project?.scenes ?? [])]) {
    const set = sceneSets.get(s.scene) ?? new Set<string>();
    s.skills.forEach((k) => set.add(keyOf(k)));
    sceneSets.set(s.scene, set);
  }
  if (opts.scene !== undefined && !sceneSets.has(opts.scene)) {
    return { status: 'unknown-scene', scene: opts.scene, scenes: [...sceneSets.keys()] };
  }

  const effective = computeContext(ctx, cfg);
  const active = new Set([...effective.globalSkills, ...effective.projectSkills].map(keyOf));
  const sources = new Map(readSources(shared.registry).map((r) => [keyOf(r), r]));
  const { states, errors } = agentStates(agents);
  const only = opts.scene === undefined ? undefined : sceneSets.get(opts.scene);

  const rows = shared.skills
    .filter((s) => !only || only.has(keyOf(s)))
    .map((s) => ({
      name: s.name,
      version: s.version,
      dir: s.dir,
      source: sources.get(keyOf(s)) ?? null,
      scenes: [...sceneSets].filter(([, set]) => set.has(keyOf(s))).map(([scene]) => scene),
      inActiveScene: active.has(keyOf(s)),
      agents: states.get(keyOf(s)) ?? [],
    }));
  return {
    status: 'ok',
    registry: shared.registry,
    agent: ctx.adapter.name,
    activeScene: cfg.active_scene,
    ...(opts.scene === undefined ? {} : { scene: opts.scene }),
    agents: agents.map((a) => a.adapter.name),
    rows,
    errors,
  };
}

// ---- why：一个技能从哪来、被谁订阅、在哪里生效 ----

export interface WhyVersion {
  version: string;
  dir: string;
  source: SourceRecord | null;
  dependsOn: string[];
}

export interface WhySubscription {
  owner: string; // Agent 的规范名；项目订阅时为项目根
  kind: 'global' | 'project';
  scene: string;
  version: string; // 该场景选中的版本
  configFile: string; // 选中它的配置文件的真实路径
  implicit: boolean; // 宽松模式下空订阅选中全部，不是显式订阅
}

export type WhyReason = 'not-subscribed' | 'not-active' | 'not-linked';

export type WhyResult =
  | { status: 'not-in-registry'; name: string; registry: string }
  | {
      status: 'ok';
      name: string;
      registry: string;
      agent: string; // 当前 Agent（规范名）
      versions: WhyVersion[];
      dependents: Array<{ name: string; version: string; range: string }>; // 依赖它的技能
      subscriptions: WhySubscription[]; // 共用注册表的全部 Agent 的全局场景，加当前项目
      agents: Array<InventoryAgentState & { version: string }>; // 各 Agent 视图里的实际状态
      effective: boolean; // 在当前 Agent 的视图里是 link 或 copy
      reason?: WhyReason; // 未生效的原因
      viewState?: LinkState; // reason 为 not-linked 时：当前 Agent 视图里的实际状态
      errors: string[];
    };

export function whyInventory(ctx: AgentContext, name: string): WhyResult {
  const shared = sharedAgents(ctx);
  const mine = shared.skills.filter((s) => s.name === name);
  if (!mine.length) return { status: 'not-in-registry', name, registry: shared.registry };

  const sources = new Map(readSources(shared.registry).map((r) => [keyOf(r), r]));
  const dependents = shared.skills.flatMap((s) =>
    s.dependsOn
      .filter((d) => d === name || d.startsWith(`${name}@`))
      .map((range) => ({ name: s.name, version: s.version, range })),
  );

  const subscriptions: WhySubscription[] = [];
  const collect = (owner: string, kind: 'global' | 'project', configFile: string, scenes: typeof shared.agents[number]['scenes']): void => {
    for (const scene of scenes) {
      for (const hit of scene.skills.filter((s) => s.name === name)) {
        subscriptions.push({ owner, kind, scene: scene.scene, version: hit.version, configFile: scene.configFile ?? configFile, implicit: scene.implicit });
      }
    }
  };
  for (const a of shared.agents) collect(a.name, 'global', a.configFile, a.scenes);
  if (shared.project) collect(shared.project.root, 'project', shared.project.configFile, shared.project.scenes);

  // 当前 Agent 总要看（即使没检测到它的目录），其余只看检测到的
  const detected = inventoryAgents(ctx);
  const contexts = Array.isArray(detected) ? detected : [];
  if (!contexts.includes(ctx)) contexts.unshift(ctx);
  const { states, errors } = agentStates(contexts);
  const agents = mine.flatMap((s) => (states.get(keyOf(s)) ?? []).map((st) => ({ ...st, version: s.version })));

  const own = agents.filter((a) => a.agent === ctx.adapter.name);
  const effective = own.some((a) => a.state === 'link' || a.state === 'copy');
  const base = {
    status: 'ok' as const,
    name,
    registry: shared.registry,
    agent: ctx.adapter.name,
    versions: mine.map((s) => ({ version: s.version, dir: s.dir, source: sources.get(keyOf(s)) ?? null, dependsOn: s.dependsOn })),
    dependents,
    subscriptions,
    agents,
    effective,
    errors,
  };
  if (effective) return base;
  if (own.length) return { ...base, reason: 'not-linked', viewState: own[0].state };
  return { ...base, reason: subscriptions.length ? 'not-active' : 'not-subscribed' };
}

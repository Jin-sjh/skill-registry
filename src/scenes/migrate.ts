// 迁移计算（scene-model design D3 第 1–7 步，任务 3.1）。
//
// 本文件只读：collectMigrationInput 只读取文件，planMigration 是纯函数。读命令在内存里使用迁移结果（任务 3.4），
// 所以 `store orphans` 等只读命令的调用链会经过这里，静态守卫要求这里不出现删除与改名。写入在 migrate-apply.ts。
import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'smol-toml';
import { isDetected } from '../adapters/detect.js';
import { agentsTomlPath, allAdapters } from '../adapters/load.js';
import { BUILTIN_ORDER } from '../adapters/builtin/index.js';
import { activeGlobalEnabled, activeProjectEnabled, defaultConfig, loadConfig, loadProjectConfig, projectConfigPath, resolveRegistryDir } from '../config.js';
import type { ProjectConfig, SkillsConfig } from '../config.js';
import { toMcpServerEntry } from '../harness.js';
import { resolveContext } from '../resolver.js';
import { readProjectionLock } from '../lock.js';
import { listSkills } from '../registry.js';
import { buildContext } from '../sdk/context.js';
import type { MCPDefinition, SkillMeta } from '../types.js';
import { effectiveScene, resolveSceneContext } from './effective.js';
import { readAgentConfig } from './agent-config.js';
import type { AgentConfigV2, SceneOverride } from './agent-config.js';
import { emptyWorkbench, readWorkbench, workbenchPath } from './workbench.js';
import type { McpLibraryDef, SceneDef, Workbench } from './workbench.js';

// ---- 输入 ----

export interface LegacyAgentInput {
  agent: string;
  configFile: string;
  harnessLockFile: string;
  config?: SkillsConfig; // 没有 config.toml（检测到、未配置）时为 undefined
  parseError?: string; // config.toml 无法解析
  registry: SkillMeta[]; // 该 Agent 生效注册表里的技能（核对时解析用）
  registryNames: string[]; // 同上的技能名（排序、去重），用于空订阅展开
  lockHarness?: string; // harness.lock 里记录的名字
}

export interface MigrationInput {
  agents: LegacyAgentInput[]; // 内置顺序，之后是只在 agents.toml 中的 Agent
  existing?: Workbench; // 已有共享文件（增量迁移）
  blockers: MigrationBlocker[]; // 与具体 Agent 无关的阻塞（agents.toml、workbench.toml 无法解析）
  project?: { root: string; config: ProjectConfig }; // 当前项目（有 .skills.toml 时），核对项目生效集合用
}

export interface MigrationBlocker {
  file: string;
  reason: string;
  agent?: string;
}

export interface MigrationOptions {
  skipAgents?: string[];
  renames?: Record<string, string>; // 场景改名：旧名 → 新名
}

// ---- 输出 ----

export interface AgentMigration {
  agent: string;
  path: string; // config.toml
  created: boolean; // 迁移前不存在
  config: AgentConfigV2;
}

export interface LockRewrite {
  agent: string;
  path: string;
  from: string;
  to: string;
}

export interface MigrationReport {
  activeHarness: Record<string, string>; // 不再使用的 active_harness 原值
  expanded: Array<{ agent: string; scene: string; count: number }>; // 空订阅展开
  createdScenes: Array<{ agent: string; scene: string }>; // 为悬空的 active_scene 新建
  harnessRenames: Array<{ from: string; to: string }>;
  mcpRenames: Array<{ agent: string; from: string; to: string }>;
  sceneRenames: Array<{ from: string; to: string }>;
}

export interface MigrationPlan {
  workbench: Workbench;
  agents: AgentMigration[];
  lockRewrites: LockRewrite[];
  report: MigrationReport;
}

export type MigrationResult = MigrationPlan | { blocked: true; reasons: MigrationBlocker[] };

// ---- 场景名 ----

// scene-management“场景名的规则”：非空、无控制字符与 / \、不超过 64 个字符。
export function validSceneName(name: string): boolean {
  // eslint-disable-next-line no-control-regex
  return typeof name === 'string' && name.length > 0 && [...name].length <= 64 && !/[\u0000-\u001f\u007f/\\]/.test(name);
}

// ---- 收集输入（只读） ----

export interface CollectOptions {
  home: string;
  env: Record<string, string | undefined>;
  platform: NodeJS.Platform;
  projectRoot?: string;
}

const uniqSorted = (xs: string[]): string[] => [...new Set(xs)].sort();

function orderedAdapterNames(home: string, blockers: MigrationBlocker[]): string[] {
  const file = agentsTomlPath(home);
  if (existsSync(file)) {
    try {
      parse(readFileSync(file, 'utf8'));
    } catch (e) {
      blockers.push({ file, reason: `用户适配描述无法解析：${e instanceof Error ? e.message.split('\n')[0] : String(e)}` });
    }
  }
  const names = allAdapters(home).map((a) => a.name);
  return [...BUILTIN_ORDER.filter((n) => names.includes(n)), ...names.filter((n) => !BUILTIN_ORDER.includes(n))];
}

export function collectMigrationInput(opts: CollectOptions): MigrationInput {
  const { home, env, platform } = opts;
  const blockers: MigrationBlocker[] = [];
  let existing: Workbench | undefined;
  try {
    existing = readWorkbench(workbenchPath(home));
  } catch (e) {
    blockers.push({ file: workbenchPath(home), reason: e instanceof Error ? e.message : String(e) });
  }
  const migrated = new Set(existing?.migratedFrom ?? []);
  const adapters = new Map(allAdapters(home).map((a) => [a.name, a]));
  const agents: LegacyAgentInput[] = [];
  const seenConfig = new Set<string>();
  for (const name of orderedAdapterNames(home, blockers)) {
    const ctx = buildContext({ agent: name, home, env, platform });
    const configFile = ctx.paths.configFile;
    if (seenConfig.has(configFile)) continue; // 两个描述指向同一配置目录时只算第一个
    seenConfig.add(configFile);
    const base = { agent: name, configFile, harnessLockFile: ctx.paths.harnessLockFile };
    if (existsSync(configFile)) {
      let kind: string;
      try {
        kind = readAgentConfig(configFile).kind;
      } catch (e) {
        agents.push({ ...base, parseError: e instanceof Error ? e.message : String(e), registry: [], registryNames: [] });
        continue;
      }
      if (kind === 'v2') continue; // 已迁移
      const config = loadConfig(configFile);
      agents.push({ ...base, config, ...registryOf(ctx.paths, config), lockHarness: lockHarness(ctx.paths.harnessLockFile) });
      continue;
    }
    const adapter = adapters.get(name);
    if (!adapter || migrated.has(name) || !isDetected(adapter, { home, platform })) continue;
    agents.push({ ...base, ...registryOf(ctx.paths, defaultConfig()), lockHarness: lockHarness(ctx.paths.harnessLockFile) });
  }
  const input: MigrationInput = { agents, existing, blockers };
  const root = opts.projectRoot;
  if (root && existsSync(projectConfigPath(root))) {
    try {
      input.project = { root, config: loadProjectConfig(root) };
    } catch (e) {
      blockers.push({ file: projectConfigPath(root), reason: e instanceof Error ? e.message : String(e) });
    }
  }
  return input;
}

function registryOf(paths: { registryDir: string; sharedRegistryDir: string }, cfg: SkillsConfig): { registry: SkillMeta[]; registryNames: string[] } {
  const registry = listSkills(resolveRegistryDir(paths, cfg));
  return { registry, registryNames: uniqSorted(registry.map((s) => s.name)) };
}

function lockHarness(path: string): string | undefined {
  try {
    return readProjectionLock(path)?.harness || undefined;
  } catch {
    return undefined; // 损坏的投影记录不改写，由 doctor 报告
  }
}

// ---- 计算（纯函数） ----

const sameSet = (a: string[], b: string[]): boolean => {
  const x = uniqSorted(a);
  const y = uniqSorted(b);
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v as object)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

// MCP 定义的内容（不含库内名字）：投影键 + 其余字段。
export const mcpContent = (d: McpLibraryDef | MCPDefinition): string => {
  const { name, server_name, ...rest } = d as McpLibraryDef;
  return stable({ key: server_name ?? name, ...rest });
};

interface AgentScenes {
  input: LegacyAgentInput;
  config: SkillsConfig;
  scenes: Map<string, { skills: string[]; mcp: string[]; model?: string }>; // 迁移后该 Agent 视角的场景
}

export function planMigration(input: MigrationInput, options: MigrationOptions = {}): MigrationResult {
  const skip = new Set([...(options.skipAgents ?? []), ...(input.existing?.skippedAgents ?? [])]);
  const renames = options.renames ?? {};
  const rn = (s: string): string => renames[s] ?? s;
  const participants = input.agents.filter((a) => !skip.has(a.agent));

  // 第 1 步：阻塞检查
  const reasons: MigrationBlocker[] = [...input.blockers];
  for (const a of participants) {
    if (a.parseError) {
      reasons.push({ agent: a.agent, file: a.configFile, reason: `配置无法解析：${a.parseError}` });
      continue;
    }
    const cfg = a.config ?? defaultConfig();
    const names = new Set([...Object.keys(cfg.scenes), cfg.active_scene, ...Object.keys(cfg.harnesses ?? {})]);
    for (const n of names) {
      if (!validSceneName(rn(n))) {
        reasons.push({ agent: a.agent, file: a.configFile, reason: `场景名不合法：${JSON.stringify(n)}（可用 skills migrate --rename 改名）` });
      }
    }
  }
  if (reasons.length) return { blocked: true, reasons };

  const report: MigrationReport = { activeHarness: {}, expanded: [], createdScenes: [], harnessRenames: [], mcpRenames: [], sceneRenames: [] };
  for (const [from, to] of Object.entries(renames)) report.sceneRenames.push({ from, to });

  // 首次迁移从没有场景开始（general 不预置，否则第一个 Agent 的 general 会被当成已有共享定义），最后补上缺失的 general。
  const wb: Workbench = input.existing ? structuredClone(input.existing) : { ...emptyWorkbench(), scenes: {} };
  wb.skippedAgents = uniqSorted([...wb.skippedAgents, ...(options.skipAgents ?? [])]);
  const preexisting = new Set(Object.keys(wb.scenes));

  // 第 6 步（先做，供 harness 场景引用）：MCP 定义库合并，记录每个 Agent 的改名映射
  const mcpMap = new Map<string, Map<string, string>>();
  for (const a of participants) {
    const map = new Map<string, string>();
    for (const [name, def] of Object.entries(a.config?.mcp ?? {})) {
      const current = wb.mcp[name];
      if (!current) {
        wb.mcp[name] = { ...def, name };
        map.set(name, name);
      } else if (mcpContent(current) === mcpContent({ ...def, name })) {
        map.set(name, name);
      } else {
        let alias = `${name}@${a.agent}`;
        for (let i = 2; wb.mcp[alias] && mcpContent(wb.mcp[alias]) !== mcpContent({ ...def, name }); i++) alias = `${name}@${a.agent}-${i}`;
        wb.mcp[alias] = { ...def, name: alias, server_name: name }; // 投影键保持原名
        map.set(name, alias);
        report.mcpRenames.push({ agent: a.agent, from: name, to: alias });
      }
    }
    mcpMap.set(a.agent, map);
  }

  // 第 2、3 步：每个 Agent 的场景（展开空订阅、悬空的 active_scene 新建）；active_scene 保留原值
  const perAgent: AgentScenes[] = participants.map((a) => {
    const cfg = a.config ?? defaultConfig();
    const lenient = cfg.mode === 'lenient';
    const expand = (list: string[], scene: string): string[] => {
      if (list.length || !lenient) return [...list];
      if (a.registryNames.length) report.expanded.push({ agent: a.agent, scene: rn(scene), count: a.registryNames.length });
      return [...a.registryNames];
    };
    const scenes = new Map<string, { skills: string[]; mcp: string[]; model?: string }>();
    for (const [name, s] of Object.entries(cfg.scenes)) scenes.set(rn(name), { skills: expand(s.global, name), mcp: [] });
    if (!scenes.has(rn(cfg.active_scene))) {
      scenes.set(rn(cfg.active_scene), { skills: expand([], cfg.active_scene), mcp: [] });
      report.createdScenes.push({ agent: a.agent, scene: rn(cfg.active_scene) });
    }
    if (cfg.active_harness) report.activeHarness[a.agent] = cfg.active_harness;
    return { input: a, config: cfg, scenes };
  });

  // 第 5 步：harness → 场景。名字与（任一 Agent 的）普通场景或已有共享场景冲突时改名 x-harness，再冲突加序号。
  const regular = new Set([...preexisting, ...perAgent.flatMap((p) => [...p.scenes.keys()])]);
  const harnessNames = uniqSorted(perAgent.flatMap((p) => Object.keys(p.config.harnesses ?? {}).map(rn)));
  const harnessTo = new Map<string, string>();
  const taken = new Set([...regular, ...harnessNames]);
  for (const h of harnessNames) {
    const alias = wb.harnessAliases[h];
    if (alias) {
      harnessTo.set(h, alias);
      continue;
    }
    if (!regular.has(h)) {
      harnessTo.set(h, h);
      continue;
    }
    let to = `${h}-harness`;
    for (let i = 2; taken.has(to); i++) to = `${h}-harness-${i}`;
    taken.add(to);
    harnessTo.set(h, to);
    wb.harnessAliases[h] = to;
    report.harnessRenames.push({ from: h, to });
  }
  for (const p of perAgent) {
    const map = mcpMap.get(p.input.agent)!;
    const ownScenes = new Map(p.scenes);
    for (const [rawName, h] of Object.entries(p.config.harnesses ?? {})) {
      const to = harnessTo.get(rn(rawName))!;
      const ref = ownScenes.get(rn(h.scene)) ?? ownScenes.get(rn(p.config.active_scene))!;
      p.scenes.set(to, { skills: [...ref.skills], mcp: h.mcp.map((m) => map.get(m) ?? m), model: h.model });
    }
  }

  // 第 4 步：按名合并。共享定义优先（已有共享文件，其次内置顺序第一个拥有该场景的 Agent）；不同的面写成该 Agent 的覆盖。
  const overrides = new Map<string, Record<string, SceneOverride>>();
  for (const p of perAgent) {
    const ov: Record<string, SceneOverride> = {};
    for (const [name, s] of p.scenes) {
      const shared = wb.scenes[name];
      if (!shared) {
        wb.scenes[name] = { skills: [...s.skills], mcp: [...s.mcp], extra: {} } satisfies SceneDef;
      } else {
        const o: SceneOverride = {};
        if (!sameSet(shared.skills, s.skills)) o.skills = [...s.skills];
        if (!sameSet(shared.mcp, s.mcp)) o.mcp = [...s.mcp];
        if (Object.keys(o).length) ov[name] = o;
      }
      if (s.model) ov[name] = { ...ov[name], model: { name: s.model } };
    }
    overrides.set(p.input.agent, ov);
  }

  // Agent 配置（schema 2）
  const agents: AgentMigration[] = perAgent.map((p) => {
    const c = p.config;
    const config: AgentConfigV2 = {
      schema: '2',
      active_scene: rn(c.active_scene),
      mode: c.mode,
      link: c.link,
      share_registry: c.share_registry,
      overrides: overrides.get(p.input.agent)!,
      extra: {},
    };
    if (c.tier_preset) config.tier_preset = c.tier_preset;
    return { agent: p.input.agent, path: p.input.configFile, created: !p.input.config, config };
  });

  // 投影记录里的 harness 名随改名改写（第 5 步）
  const lockRewrites: LockRewrite[] = [];
  for (const p of perAgent) {
    const from = p.input.lockHarness;
    if (!from) continue;
    const to = harnessTo.get(rn(from));
    if (to && to !== from) lockRewrites.push({ agent: p.input.agent, path: p.input.harnessLockFile, from, to });
  }

  if (!wb.scenes.general) wb.scenes.general = { skills: [], mcp: [], extra: {} };
  wb.migratedFrom = [...wb.migratedFrom, ...participants.map((a) => a.agent).filter((n) => !wb.migratedFrom.includes(n))];
  return { workbench: wb, agents, lockRewrites, report };
}



// ---- 核对（design D3 第 8 步，任务 3.2） ----
// 对每个参与的 Agent 比较迁移前（旧解析）与迁移后（新解析）的：全局生效集合、当前项目的项目生效集合、
// 按当前投影记录与场景计算出的、写到目标文件里的 MCP 条目（投影键 → 条目）与模型值。

export interface ProjectionView {
  mcp: Record<string, unknown>;
  model?: string;
}

export interface AgentView {
  global: string[]; // 名@版本，排序
  project: string[];
  projection?: ProjectionView;
}

export interface VerifyDiff {
  agent: string;
  item: 'global' | 'project' | 'mcp' | 'model';
  before: unknown;
  after: unknown;
}

export interface VerifyResult {
  agents: Array<{ agent: string; before: AgentView; after: AgentView }>;
  diffs: VerifyDiff[];
}

const ids = (skills: Array<{ name: string; version: string }>): string[] => skills.map((x) => `${x.name}@${x.version}`).sort();

function oldView(a: LegacyAgentInput, project: MigrationInput['project']): AgentView {
  const cfg = a.config ?? defaultConfig();
  const res = resolveContext(activeGlobalEnabled(cfg), project ? activeProjectEnabled(project.config, cfg.active_scene) : [], cfg.mode, a.registry);
  const view: AgentView = { global: ids(res.globalSkills), project: ids(res.projectSkills) };
  const h = a.lockHarness ? cfg.harnesses?.[a.lockHarness] : undefined;
  if (h) {
    const mcp: Record<string, unknown> = {};
    for (const m of h.mcp) {
      const def = cfg.mcp?.[m];
      if (def) mcp[def.name] = toMcpServerEntry(def);
    }
    view.projection = { mcp, ...(h.model ? { model: h.model } : {}) };
  }
  return view;
}

function newView(a: LegacyAgentInput, plan: MigrationPlan, project: MigrationInput['project'], withProjection: boolean): AgentView {
  const am = plan.agents.find((x) => x.agent === a.agent)!;
  const wb = plan.workbench;
  const scene = am.config.active_scene;
  const eff = effectiveScene(wb.scenes, am.config.overrides, scene);
  const res = resolveSceneContext({
    globalSkills: eff?.skills ?? [],
    project: project ? { additions: activeProjectEnabled(project.config, scene) } : undefined,
    mode: am.config.mode,
    registry: a.registry,
  });
  const view: AgentView = { global: ids(res.globalSkills), project: ids(res.projectSkills) };
  if (withProjection && a.lockHarness) {
    const name = plan.lockRewrites.find((l) => l.agent === a.agent)?.to ?? a.lockHarness;
    const target = effectiveScene(wb.scenes, am.config.overrides, name);
    if (target) {
      const mcp: Record<string, unknown> = {};
      for (const n of target.mcp) {
        const def = wb.mcp[n];
        if (def) mcp[def.server_name ?? def.name] = toMcpServerEntry(def);
      }
      view.projection = { mcp, ...(target.model?.name ? { model: target.model.name } : {}) };
    }
  }
  return view;
}

export function verifyMigration(input: MigrationInput, plan: MigrationPlan): VerifyResult {
  const result: VerifyResult = { agents: [], diffs: [] };
  for (const a of input.agents) {
    if (!plan.agents.some((x) => x.agent === a.agent)) continue; // 跳过的 Agent
    const before = oldView(a, input.project);
    const after = newView(a, plan, input.project, Boolean(before.projection));
    result.agents.push({ agent: a.agent, before, after });
    const cmp = (item: VerifyDiff['item'], x: unknown, y: unknown): void => {
      if (stable(x ?? null) !== stable(y ?? null)) result.diffs.push({ agent: a.agent, item, before: x, after: y });
    };
    cmp('global', before.global, after.global);
    cmp('project', before.project, after.project);
    cmp('mcp', before.projection?.mcp, after.projection?.mcp);
    cmp('model', before.projection?.model, after.projection?.model);
  }
  return result;
}

// 核对通过返回计划本身；不一致时阻塞（不写任何文件），原因列出 Agent、项目与前后值。
export function checkPlan(input: MigrationInput, plan: MigrationPlan): MigrationResult {
  const { diffs } = verifyMigration(input, plan);
  if (!diffs.length) return plan;
  return {
    blocked: true,
    reasons: diffs.map((d) => ({
      agent: d.agent,
      file: input.agents.find((a) => a.agent === d.agent)!.configFile,
      reason: `迁移核对不一致（${d.item}）：迁移前 ${JSON.stringify(d.before ?? null)}，迁移后 ${JSON.stringify(d.after ?? null)}`,
    })),
  };
}

// 计算并核对：写入（任务 3.3）与内存迁移视图（任务 3.4）都经这里。
export function prepareMigration(input: MigrationInput, options: MigrationOptions = {}): MigrationResult {
  const plan = planMigration(input, options);
  return 'blocked' in plan ? plan : checkPlan(input, plan);
}

// scene 命令族（scene-model 任务 4.1，规格 scene-management）。
//
// 场景定义在共享场景文件里，对任一 Agent 修改（不带 --override）后其他 Agent 一样看到；
// --override 只改当前 Agent（client 的 Agent）的覆盖，覆盖按面整体替换。
// 写入前先在（内存）迁移结果上校验，失败时不迁移、不写任何文件；C3–C5 没有共享场景文件时返回 migration-required。
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readSources } from '../registry/sources.js';
import { parsePortable, portableDef, refillItems, renderPortable, sameAsImported } from '../scenes/portable.js';
import type { PortableSkill, Redaction } from '../scenes/portable.js';
import { parse as parseToml } from 'smol-toml';
import { getSkill } from '../registry.js';
import { parseFrontmatter } from '../yaml.js';
import { buildContext } from '../sdk/context.js';
import { mergeIntoLibrary, modelOf, reverseTier, serversOf } from '../scenes/capture.js';
import type { CapturedMcp } from '../scenes/capture.js';
import { defaultPreset } from '../scenes/tiers.js';
import { registryDirOf } from './context.js';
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
  | { status: 'agent-not-migrated'; agent: string }
  | { status: 'needs-model-choice'; agent: string; model: string; preset: string }
  | { status: 'source-unreadable'; file: string; reason: string };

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
  gateOpts: { apply?: boolean } = {},
): SceneWriteResult<T> {
  try {
    const g = migrationGate(ctx, command, gateOpts, (_view, m) => {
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

// ---- scene capture（任务 6.1，design D9）----
// 以某 Agent 当前状态建场景：全局视图 .skills.lock 记录的技能（不在注册表里的列为未入库）、MCP 文件里的全部 server
// （并入定义库）、当前模型（按该 Agent 的预设反推档位）。默认预览，--apply 才写。

export interface CaptureOptions {
  fromAgent: string;
  modelTier?: string; // 指定档位（反推不出或想换档时）
  keepModel?: boolean; // 把具体模型名写成 fromAgent 的覆盖
  apply?: boolean;
}

export interface CapturePlan {
  scene: string;
  from: string;
  applied: boolean;
  skills: string[]; // 名@版本
  unregistered: Array<{ name: string; version: string }>;
  mcp: CapturedMcp[];
  model?: { tier?: Tier; name?: string; current?: string; override?: string };
}

export type CaptureResult = ({ status: 'ok' } & CapturePlan) | Fail;

function lockedSkills(file: string): Array<{ name: string; version: string }> {
  if (!existsSync(file)) return [];
  const doc = parseToml(readFileSync(file, 'utf8')) as Record<string, any>;
  return (Array.isArray(doc.skills) ? doc.skills : []).map((s: any) => ({ name: String(s.name ?? ''), version: String(s.version ?? '') })).filter((s: { name: string }) => s.name);
}

// 视图里带 SKILL.md、却不在 lock 里的真实技能目录（未经同步，或别的工具放的）。版本取 SKILL.md，缺省 0.0.0，与导入规则一致。
function unmanagedViewSkills(viewDir: string, marker: string, locked: Set<string>): Array<{ name: string; version: string }> {
  if (!existsSync(viewDir)) return [];
  const out: Array<{ name: string; version: string }> = [];
  for (const name of readdirSync(viewDir).sort()) {
    if (locked.has(name)) continue;
    const dir = join(viewDir, name);
    try {
      if (!statSync(dir).isDirectory() || !existsSync(join(dir, marker))) continue;
      const fm = parseFrontmatter(readFileSync(join(dir, marker), 'utf8'));
      out.push({ name, version: String(fm.version ?? '0.0.0') });
    } catch {
      /* 读不了的条目不算 */
    }
  }
  return out;
}

export function sceneCapture(ctx: AgentContext, name: string, opts: CaptureOptions): CaptureResult {
  const other = buildContext({ agent: opts.fromAgent, home: ctx.home, env: ctx.env, platform: ctx.platform, projectRoot: ctx.projectRoot });
  const agent = other.adapter.name;
  const registry = registryDirOf(other);
  const skills: string[] = [];
  const unregistered: Array<{ name: string; version: string }> = [];
  const locked = lockedSkills(other.paths.lockFile);
  const lockedNames = new Set(locked.map((x) => x.name));
  const found = [...locked, ...unmanagedViewSkills(other.paths.viewDir, other.paths.skillMarker, lockedNames)];
  for (const s of found) {
    if (getSkill(registry, s.name, s.version)) skills.push(`${s.name}@${s.version}`);
    else unregistered.push(s);
  }
  const servers = other.profile.mcpConfigPaths ? serversOf(other.profile.mcpConfigPaths.user) : { ok: true as const, value: [] };
  const current = modelOf(other.profile.modelConfig);

  const check = (m: SceneModelState): Fail | undefined => {
    if (!validSceneName(name)) return { status: 'invalid-name', name };
    if (m.workbench.scenes[name]) return { status: 'scene-exists', scene: name };
    if (opts.modelTier !== undefined && !isTier(opts.modelTier)) return { status: 'invalid-tier', tier: opts.modelTier, tiers: TIERS };
    if (!servers.ok) return { status: 'source-unreadable', file: servers.file, reason: servers.reason };
    if (!current.ok) return { status: 'source-unreadable', file: current.file, reason: current.reason };
    if (opts.keepModel && current.value && !m.agents[agent]) return { status: 'agent-not-migrated', agent };
    if (current.value && opts.modelTier === undefined && !opts.keepModel) {
      const preset = m.agents[agent]?.config.tier_preset || defaultPreset(agent);
      if (!reverseTier(current.value, preset, m.workbench.tierPresets)) return { status: 'needs-model-choice', agent, model: current.value, preset };
    }
    return undefined;
  };
  const plan = (m: SceneModelState, applied: boolean): CapturePlan => {
    const mcp = mergeIntoLibrary(m.workbench.mcp, servers.ok ? servers.value : [], agent);
    const cur = current.ok ? current.value : undefined;
    let model: CapturePlan['model'];
    if (opts.modelTier !== undefined) model = { tier: opts.modelTier as Tier, ...(cur ? { current: cur } : {}) };
    else if (cur && opts.keepModel) model = { name: cur, current: cur, override: agent };
    else if (cur) {
      const preset = m.agents[agent]?.config.tier_preset || defaultPreset(agent);
      model = { tier: reverseTier(cur, preset, m.workbench.tierPresets)!, current: cur };
    }
    return { scene: name, from: agent, applied, skills, unregistered, mcp, ...(model ? { model } : {}) };
  };

  if (!opts.apply) {
    const { model: m } = readModel(ctx, 'scene capture');
    const f = check(m);
    if (f) return f;
    return { status: 'ok', ...plan(structuredClone(m), false) };
  }
  return sceneWrite(
    ctx,
    'scene capture',
    check,
    (m) => {
      const p = plan(m, true);
      m.workbench.scenes[name] = { skills: [...skills], mcp: p.mcp.map((x) => x.name), ...(p.model?.tier ? { model: { tier: p.model.tier } } : {}), extra: {} };
      if (p.model?.override) {
        const c = m.agents[agent].config;
        c.overrides[name] = { ...c.overrides[name], model: { name: p.model.name! } };
      }
      return p;
    },
    { apply: true },
  );
}

// ---- scene export（任务 6.2，design D9）----
// 只读：只导出共享定义（不含任何 Agent 的覆盖与项目信息）。--out 时写到该文件，否则结果 text 交给调用方输出。

export interface SceneExportOptions {
  out?: string; // 绝对路径
  allowSecrets?: boolean;
}

export type SceneExportResult =
  | { status: 'ok'; scene: string; text: string; out?: string; redacted: Redaction[]; missingMcp: string[]; notice?: string }
  | { status: 'scene-missing'; scene: string };

export function sceneExport(ctx: AgentContext, name: string, opts: SceneExportOptions = {}): SceneExportResult {
  const { model: m, notice } = readModel(ctx, 'scene export');
  const scene = m.workbench.scenes[name];
  if (!scene) return { status: 'scene-missing', scene: name };
  const registry = registryDirOf(ctx);
  const sources = readSources(registry);
  const skills: PortableSkill[] = scene.skills.map((entry) => {
    const at = entry.indexOf('@');
    const skill = at > 0 ? entry.slice(0, at) : entry;
    const range = at > 0 ? entry.slice(at + 1) : undefined;
    const version = getSkill(registry, skill, range ?? '*')?.version;
    const rec = version ? sources.find((r) => r.name === skill && r.version === version) : undefined;
    return {
      name: skill,
      ...(range !== undefined ? { range } : {}),
      ...(version !== undefined ? { version } : {}),
      source: rec ? { kind: rec.kind, location: rec.location, ...(rec.ref !== undefined ? { ref: rec.ref } : {}), subpath: rec.subpath } : 'unknown',
    };
  });
  const redacted: Redaction[] = [];
  const missingMcp = scene.mcp.filter((n) => !m.workbench.mcp[n]);
  const mcp = scene.mcp.filter((n) => m.workbench.mcp[n]).map((n) => portableDef(m.workbench.mcp[n], Boolean(opts.allowSecrets), redacted));
  const text = renderPortable({ name, scene, skills, mcp });
  if (opts.out) {
    mkdirSync(dirname(opts.out), { recursive: true });
    writeFileSync(opts.out, text);
  }
  return { status: 'ok', scene: name, text, ...(opts.out ? { out: opts.out } : {}), redacted, missingMcp, ...(notice ? { notice } : {}) };
}

// ---- scene import（任务 6.3，design D9）----
// 默认预览，--apply 才写。缺失技能只列出与安装提示，不安装；MCP 同名同内容复用，不同则库名改为 <名>@import、保留投影键。

export interface SceneImportOptions {
  as?: string; // 新场景名，缺省用文件里的 name
  apply?: boolean;
}

export interface SceneImportPlan {
  scene: string;
  applied: boolean;
  skills: string[];
  missing: Array<{ name: string; version?: string; hint: string }>;
  mcp: CapturedMcp[];
  refill: Array<{ mcp: string; items: string[] }>;
  model?: { tier: Tier };
}

export type SceneImportResult = ({ status: 'ok' } & SceneImportPlan) | { status: 'invalid-file'; reason: string } | Fail;

const installHint = (s: PortableSkill): string => {
  const src = s.source === 'unknown' ? '<来源>' : s.source.kind === 'github' ? `github:${s.source.location}` : s.source.location;
  return `skills install ${src} --skill ${s.name}`;
};

export function sceneImport(ctx: AgentContext, text: string, opts: SceneImportOptions = {}): SceneImportResult {
  const parsed = parsePortable(text);
  if (!parsed.ok) return { status: 'invalid-file', reason: parsed.reason };
  const p = parsed.scene;
  const name = opts.as ?? p.name;
  const registry = registryDirOf(ctx);
  const skills = p.skills.map((s) => (s.range !== undefined ? `${s.name}@${s.range}` : s.name));
  const missing = p.skills
    .filter((s) => !getSkill(registry, s.name, s.range ?? '*'))
    .map((s) => ({ name: s.name, ...(s.version !== undefined ? { version: s.version } : {}), hint: installHint(s) }));

  const check = (m: SceneModelState): Fail | undefined => {
    if (!validSceneName(name)) return { status: 'invalid-name', name };
    if (m.workbench.scenes[name]) return { status: 'scene-exists', scene: name };
    return undefined;
  };
  const plan = (m: SceneModelState, applied: boolean): SceneImportPlan => {
    const lib = m.workbench.mcp;
    const refill: SceneImportPlan['refill'] = [];
    const mcp = p.mcp.map((def): CapturedMcp => {
      const key = def.name;
      const server = def.server_name ?? key;
      if (lib[key] && sameAsImported(lib[key], def)) return { name: key, server: lib[key].server_name ?? key, action: 'reused' };
      let alias = key;
      let action: CapturedMcp['action'] = 'added';
      if (lib[key]) {
        alias = `${key}@import`;
        for (let i = 2; lib[alias] && !sameAsImported(lib[alias], { ...def, name: alias }); i++) alias = `${key}@import-${i}`;
        if (lib[alias]) return { name: alias, server: lib[alias].server_name ?? key, action: 'reused' };
        action = 'renamed';
      }
      lib[alias] = { ...def, name: alias, ...(alias !== key || def.server_name ? { server_name: server } : {}) };
      const items = refillItems(def);
      if (items.length) refill.push({ mcp: alias, items });
      return { name: alias, server, action };
    });
    return { scene: name, applied, skills, missing, mcp, refill, ...(p.tier ? { model: { tier: p.tier } } : {}) };
  };

  if (!opts.apply) {
    const { model: m } = readModel(ctx, 'scene import');
    const f = check(m);
    if (f) return f;
    return { status: 'ok', ...plan(structuredClone(m), false) };
  }
  return sceneWrite(
    ctx,
    'scene import',
    check,
    (m) => {
      const r = plan(m, true);
      m.workbench.scenes[name] = { skills: [...skills], mcp: r.mcp.map((x) => x.name), ...(p.tier ? { model: { tier: p.tier } } : {}), extra: {} };
      return r;
    },
    { apply: true },
  );
}

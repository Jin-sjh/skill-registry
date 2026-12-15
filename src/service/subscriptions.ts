// 场景与订阅的增删（D3）。服务层只读写配置，不输出文字。
// 入口负责渲染与同步：CLI 与桌面端的差异（例如 setScene 不同步）由入口决定。
// 写入顺序与原实现保持一致：先改配置，再由入口输出或同步。
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pruneBackups } from '../backups/retention.js';
import { readLockedNames } from '../lock.js';
import { loadProjectConfig, projectLockPath, saveProjectConfig } from '../config.js';
import { planTargets, projectFiles } from '../projection/target.js';
import type { FileResult } from '../projection/target.js';
import { legacyViewFrom, readAgentConfig } from '../scenes/agent-config.js';
import { parseDep, satisfies } from '../version.js';
import type { AgentContext } from '../sdk/context.js';
import { agentEffective } from '../scenes/model.js';
import type { SceneModelState } from '../scenes/model.js';
import { mutateSceneModel } from '../scenes/model-write.js';
import { resolveModel } from '../scenes/tiers.js';
import { workbenchPath } from '../scenes/workbench.js';
import type { MCPDefinition } from '../types.js';
import { hasProjectConfig, readConfig, registrySkills, writeConfig } from './context.js';
import { migrationGate } from './migration.js';
import { syncScene } from './sync.js';
import { viewInSync } from './links.js';
import type { SyncOptions, SyncResult } from './sync.js';
import { contextFor, resolveTargets, runForAgents } from './workbench.js';
import type { GroupResult, TargetOptions } from './workbench.js';

export interface RemoveOptions {
  // 桌面端的删除总是写回配置；CLI 只在场景存在时写回。两者保持原样（D3）。
  alwaysSave?: boolean;
}

// 只写配置：切换活动场景，场景不存在时先创建。返回新的活动场景名。
// scene-model（任务 7.4）：本 Agent 已在场景模型里时，下面这些旧接口（桌面端与 SDK 的 scene 分组在用）改写新模型，
// 语义保持：场景不存在时隐式新建（空场景），订阅改动落在本 Agent 的覆盖（有技能覆盖时）或共享定义上。
function inSceneModel(ctx: AgentContext, command: string): boolean {
  return ensureSceneModel(ctx, command);
}

// scene-model（任务 7.8）：改场景模型的旧接口先过触发表（需要时自动迁移），之后本 Agent 在新模型里就走新模型；
// 仍未迁移的情形（SKILLS_NO_MIGRATE=1、旧写入模式）沿用旧实现——只有桌面端 IPC 与 SDK 的旧 scene 方法用到。
export function ensureSceneModel(ctx: AgentContext, command: string): boolean {
  if (legacyWrites(ctx) || migrationGate(ctx, command).status === 'migration-required') return false;
  return sceneModelExists(ctx.home) && readAgentConfig(ctx.paths.configFile).kind === 'v2';
}

function modelEnv(ctx: AgentContext) {
  return { home: ctx.home, env: ctx.env, platform: ctx.platform };
}

function skillList(m: SceneModelState, agent: string, scene: string): { get: () => string[]; set: (l: string[]) => void } {
  if (!m.workbench.scenes[scene]) m.workbench.scenes[scene] = { skills: [], mcp: [], extra: {} };
  const o = m.agents[agent]?.config.overrides[scene];
  if (o?.skills) return { get: () => o.skills!, set: (l) => void (o.skills = l) };
  const def = m.workbench.scenes[scene];
  return { get: () => def.skills, set: (l) => void (def.skills = l) };
}

export function setActiveScene(ctx: AgentContext, scene: string): string {
  if (inSceneModel(ctx, 'use')) {
    mutateSceneModel(modelEnv(ctx), (m) => {
      if (!m.workbench.scenes[scene]) m.workbench.scenes[scene] = { skills: [], mcp: [], extra: {} };
      m.agents[ctx.adapter.name].config.active_scene = scene;
    });
    return scene;
  }
  const cfg = readConfig(ctx);
  if (!cfg.scenes[scene]) cfg.scenes[scene] = { global: [] };
  cfg.active_scene = scene;
  writeConfig(ctx, cfg);
  return cfg.active_scene;
}

// 切换场景并同步。afterSave 在配置写入之后、同步之前执行，供 CLI 保持“已切换”提示的位置。
export function useScene(
  ctx: AgentContext,
  scene: string,
  opts: { afterSave?: () => void } = {},
): SyncResult {
  setActiveScene(ctx, scene);
  opts.afterSave?.();
  return syncScene(ctx, { prune: false, dryRun: false });
}

export function addGlobal(ctx: AgentContext, name: string, scene: string): void {
  if (inSceneModel(ctx, 'add')) {
    mutateSceneModel(modelEnv(ctx), (m) => {
      const l = skillList(m, ctx.adapter.name, scene);
      if (!l.get().includes(name)) l.set([...l.get(), name]);
    });
    return;
  }
  const cfg = readConfig(ctx);
  if (!cfg.scenes[scene]) cfg.scenes[scene] = { global: [] };
  if (!cfg.scenes[scene].global.includes(name)) cfg.scenes[scene].global.push(name);
  writeConfig(ctx, cfg);
}

// 返回该技能原先是否在订阅里（不在时仍照旧保存与同步，只把结果标为 not-subscribed）
export function removeGlobal(ctx: AgentContext, name: string, scene: string, opts: RemoveOptions = {}): boolean {
  if (inSceneModel(ctx, 'remove')) {
    return mutateSceneModel(modelEnv(ctx), (m) => {
      if (!m.workbench.scenes[scene]) return false;
      const l = skillList(m, ctx.adapter.name, scene);
      const had = l.get().includes(name);
      if (had) l.set(l.get().filter((x) => x !== name));
      return had;
    });
  }
  const cfg = readConfig(ctx);
  let had = false;
  if (cfg.scenes[scene]) {
    had = cfg.scenes[scene].global.includes(name);
    cfg.scenes[scene].global = cfg.scenes[scene].global.filter((item) => item !== name);
  }
  if (opts.alwaysSave || cfg.scenes[scene]) writeConfig(ctx, cfg);
  return had;
}

export function addProject(root: string, name: string, scene: string): void {
  const cfg = loadProjectConfig(root);
  if (!cfg.scenes[scene]) cfg.scenes[scene] = { project: [] };
  if (!cfg.scenes[scene].project.includes(name)) cfg.scenes[scene].project.push(name);
  saveProjectConfig(root, cfg);
}

export function removeProject(root: string, name: string, scene: string, opts: RemoveOptions = {}): boolean {
  const cfg = loadProjectConfig(root);
  let had = false;
  if (cfg.scenes[scene]) {
    had = cfg.scenes[scene].project.includes(name);
    cfg.scenes[scene].project = cfg.scenes[scene].project.filter((item) => item !== name);
  }
  if (opts.alwaysSave || cfg.scenes[scene]) saveProjectConfig(root, cfg);
  return had;
}

// 场景定义的增删（桌面端的 addScene / removeScene）。
export type AddSceneResult = { status: 'duplicate' } | { status: 'ok' };

export function addScene(ctx: AgentContext, name: string): AddSceneResult {
  if (inSceneModel(ctx, 'scene add')) {
    return mutateSceneModel(modelEnv(ctx), (m): AddSceneResult => {
      if (m.workbench.scenes[name]) return { status: 'duplicate' };
      m.workbench.scenes[name] = { skills: [], mcp: [], extra: {} };
      return { status: 'ok' };
    });
  }
  const cfg = readConfig(ctx);
  if (cfg.scenes[name]) return { status: 'duplicate' };
  cfg.scenes[name] = { global: [] };
  writeConfig(ctx, cfg);
  return { status: 'ok' };
}

// 与现状一致：不检查是否存在，总是写回（空名称等校验属于 scene-model 变更）。
export function removeScene(ctx: AgentContext, name: string): void {
  if (inSceneModel(ctx, 'scene remove')) {
    // 与旧接口一致不报错；general 始终保留（scene-management）
    if (name === 'general') return;
    mutateSceneModel(modelEnv(ctx), (m) => {
      delete m.workbench.scenes[name];
      for (const a of Object.values(m.agents)) delete a.config.overrides[name];
    });
    return;
  }
  const cfg = readConfig(ctx);
  delete cfg.scenes[name];
  writeConfig(ctx, cfg);
}

// ---- scene-model：use 与 sync 改用新模型（design D5，任务 4.4）----
// 作用对象见 service/workbench.ts。共享场景文件不存在时（C3–C5）由入口走上面的旧路径；
// 带新选项时这里返回 migration-required，不写任何文件。

export interface SceneUseOptions {
  keep?: boolean; // 不收窄
  dryRun?: boolean;
  adopt?: boolean; // 接管目标文件里同名的手写 server
  scope?: 'global' | 'project';
  unpin?: boolean;
}

export type SceneUseAgent = {
  status: 'ok';
  scene: string;
  sync: SyncResult;
  projection: FileResult[]; // 每个目标文件一条
  warnings: string[];
  modelStatus?: 'tier-unmapped'; // 档位在预设中没有对应模型，未投影模型
};

export type SceneUseResult =
  | { status: 'migration-required' }
  | { status: 'scene-missing'; scene: string }
  | { status: 'no-project-root' }
  | { status: 'not-pinned'; project: string }
  | ({
      status: 'ok';
      scope: 'global' | 'project';
      scene?: string; // --unpin 时没有
      unpin: boolean;
      project?: string; // 项目范围时的项目根
      dryRun: boolean;
      followers: string[];
    } & GroupResult<SceneUseAgent | { status: 'agent-not-migrated' }>);

export type SceneSyncResult = { status: 'migration-required' } | ({ status: 'ok' } & GroupResult<{ status: 'ok'; sync: SyncResult }>);

// 内部开关（不对用户公开）：SKILLS_LEGACY_WRITES=1 且没有共享场景文件时，命令按迁移前的旧实现写旧配置、不迁移。
// 只用于测试构造“迁移前”的配置（C0 夹具、旧基线）；用户的应急开关是 SKILLS_NO_MIGRATE。
export function legacyWrites(ctx: { home: string; env: Record<string, string | undefined> }): boolean {
  return ctx.env.SKILLS_LEGACY_WRITES === '1' && !sceneModelExists(ctx.home);
}

export function sceneModelExists(home: string): boolean {
  return existsSync(workbenchPath(home));
}

// 已登记、仍存在、未固定场景的项目（全局 use 后提示它们跟随全局）
export function unpinnedProjects(m: SceneModelState): string[] {
  return m.workbench.projects
    .map((p) => p.path)
    .filter((p) => {
      if (!existsSync(p)) return false;
      try {
        return !loadProjectConfig(p).scene;
      } catch {
        return false;
      }
    });
}

// 场景库的定义换成投影所需的形状：server 键用 server_name（缺省为库里的名字）
function mcpDefinitions(m: SceneModelState): Record<string, MCPDefinition> {
  return Object.fromEntries(
    Object.entries(m.workbench.mcp).map(([name, d]) => {
      const { server_name, ...def } = d;
      return [name, { ...def, name: server_name ?? def.name }];
    }),
  );
}

// root：项目范围时投影到项目级文件，否则用户级。MCP 与模型按目标文件一次读改写（projection/target.ts）。
export function projectScene(
  ctx: AgentContext,
  m: SceneModelState,
  scene: string,
  opts: { dryRun: boolean; adopt?: boolean; root?: string },
): Pick<SceneUseAgent, 'projection' | 'warnings' | 'modelStatus'> {
  const out: Pick<SceneUseAgent, 'projection' | 'warnings' | 'modelStatus'> = { projection: [], warnings: [] };
  const eff = agentEffective(m, ctx.adapter.name, scene);
  if (!eff) return out;
  const profile = ctx.profile;
  const defs = mcpDefinitions(m);
  const enabled: MCPDefinition[] = [];
  for (const n of eff.mcp) {
    if (defs[n]) enabled.push(defs[n]);
    else out.warnings.push(`跳过缺失的 MCP 定义 ${n}`);
  }
  if (!profile.mcpConfigPaths && eff.mcp.length) out.warnings.push(`agent ${profile.name} 未配置 MCP 投影路径，跳过 MCP 投影`);
  // 场景没有模型时不改模型字段；档位按预设换算，未映射时跳过并标 tier-unmapped（design D7）
  let model: string | undefined;
  const res = resolveModel({
    model: eff.model,
    agent: profile.name,
    tierPreset: m.agents[ctx.adapter.name]?.config.tier_preset,
    userPresets: m.workbench.tierPresets,
  });
  if (res.kind === 'name') model = res.name;
  else if (res.kind === 'tier-unmapped') {
    out.modelStatus = 'tier-unmapped';
    out.warnings.push(
      `tier-unmapped：预设 ${res.preset} 没有档位 ${res.tier} 对应的模型，跳过模型投影（在 workbench.toml 的 [tiers.presets.${res.preset}] 中设置 ${res.tier} = "<模型名>"）`,
    );
  }
  const mc = profile.modelConfig;
  if (model && mc?.kind === 'ui-only') out.warnings.push(`请在 ${profile.name} 的界面中选择模型 ${model}（本工具不写入模型配置）`);
  const scope = opts.root ? 'project' : 'global';
  const requests = planTargets({ profile, scope, root: opts.root, mcp: enabled, model });
  if (model && mc?.kind === 'file' && !requests.some((r) => r.model)) out.warnings.push(`agent ${profile.name} 没有${scope === 'project' ? '项目级' : '用户级'}模型文件，跳过模型投影`);
  if (scope === 'project' && profile.modelConfig?.shape === 'codex-toml' && requests.length) {
    out.warnings.push('项目级 .codex/config.toml 只在 Codex 信任该项目时生效（Codex 的受信任项目设置）');
  }
  out.projection = projectFiles({ requests, owner: scene, lockPath: ctx.paths.harnessLockFile, dryRun: opts.dryRun, adopt: opts.adopt });
  return out;
}

export function useSceneModel(t: TargetOptions, scene: string | undefined, opts: SceneUseOptions = {}): SceneUseResult {
  const dryRun = Boolean(opts.dryRun);
  const scope = opts.scope ?? 'global';
  const unpin = Boolean(opts.unpin);
  const root = t.projectRoot;
  if (scope === 'project' && !root) return { status: 'no-project-root' };
  if (unpin && root && !(hasProjectConfig(root) && loadProjectConfig(root).scene)) return { status: 'not-pinned', project: root };
  const targets = resolveTargets(t);
  let gate;
  try {
    // 校验在（内存）迁移结果上先做：场景不存在时不迁移、不写任何文件
    gate = migrationGate(contextFor(t, targets.agents[0]), 'use', { dryRun }, (_v, m) => {
      if (scene !== undefined && !m.workbench.scenes[scene]) throw new SceneMissing();
    });
  } catch (e) {
    if (e instanceof SceneMissing) return { status: 'scene-missing', scene: scene! };
    throw e;
  }
  if (gate.status === 'migration-required') return { status: 'migration-required' };
  if (scene !== undefined && !gate.model!.workbench.scenes[scene]) return { status: 'scene-missing', scene };
  let model = gate.model!;

  // 项目范围：先改写 .skills.toml 的固定并登记项目（各 Agent 共用），再逐 Agent 同步项目视图与投影
  if (scope === 'project' && !dryRun) {
    const cfg = loadProjectConfig(root!);
    if (unpin) delete cfg.scene;
    else cfg.scene = scene;
    saveProjectConfig(root!, cfg);
    if (!unpin) {
      model = mutateSceneModel(t, (m) => {
        if (!m.workbench.projects.some((p) => p.path === root)) m.workbench.projects.push({ path: root! });
        return m;
      });
    }
  }

  // 项目锁各 Agent 共用：循环前读一次（见 SyncOptions.projectLockedNames）
  const projectLockedNames = scope === 'project' && root && !opts.keep ? readLockedNames(projectLockPath(root)) ?? new Set<string>() : undefined;
  const groups = runForAgents<SceneUseAgent | { status: 'agent-not-migrated' }>(
    t,
    (ctx) => {
      if (!model.agents[ctx.adapter.name]) return { status: 'agent-not-migrated' };
      if (scope === 'global' && !dryRun) {
        model = mutateSceneModel(t, (m) => {
          m.agents[ctx.adapter.name].config.active_scene = scene!;
          return m;
        });
      }
      const sync =
        scope === 'project'
          ? syncScene(ctx, { prune: false, dryRun, narrow: !opts.keep, projectOnly: true, pin: unpin ? null : scene, projectLockedNames })
          : syncScene(ctx, { prune: false, dryRun, narrow: !opts.keep, scene });
      // 取消固定只重新同步项目视图，不投影
      const projection =
        sync.blocked || unpin
          ? { projection: [], warnings: [] }
          : projectScene(ctx, model, scene!, { dryRun, adopt: opts.adopt, root: scope === 'project' ? root : undefined });
      if (!dryRun) pruneBackups(ctx);
      return { status: 'ok', scene: scene ?? '', sync, ...projection };
    },
    targets,
  );
  return {
    status: 'ok',
    scope,
    ...(scene !== undefined ? { scene } : {}),
    unpin,
    ...(scope === 'project' ? { project: root } : {}),
    dryRun,
    followers: scope === 'global' ? unpinnedProjects(model) : [],
    ...groups,
  };
}

class SceneMissing extends Error {}

export function syncSceneModel(t: TargetOptions, opts: Omit<SyncOptions, 'restore' | 'narrow' | 'scene'>): SceneSyncResult {
  const targets = resolveTargets(t);
  const gate = migrationGate(contextFor(t, targets.agents[0]), 'sync', { dryRun: opts.dryRun });
  if (gate.status === 'migration-required') return { status: 'migration-required' };
  return { status: 'ok', ...runForAgents(t, (ctx) => ({ status: 'ok' as const, sync: syncScene(ctx, opts) }), targets) };
}

// ---- scene-model：add 与 remove（design D5，任务 4.6）----
// 写入前在（内存）迁移结果上校验：技能在注册表中存在、范围有版本满足、场景存在；任一不满足时不迁移、不写任何文件。
// 不带 --override 时改共享定义，--override 改显式 Agent 的覆盖。改完后同步各目标 Agent 的视图（不收窄、不 prune）。

export interface SceneEditOptions {
  scene?: string;
  project?: boolean;
  override?: boolean;
}

export type SceneEditResult =
  | { status: 'migration-required' }
  | { status: 'skill-missing'; skill: string }
  | { status: 'range-unsatisfied'; skill: string; range: string; versions: string[] }
  | { status: 'scene-missing'; scene: string }
  | { status: 'scene-ambiguous'; scenes: Record<string, string> }
  | { status: 'override-needs-agent' }
  | { status: 'no-project-root' }
  | { status: 'not-subscribed'; skill: string; scene: string }
  | ({
      status: 'ok';
      action: 'add' | 'remove';
      skill: string;
      scene: string;
      scope: 'global' | 'project';
      override: boolean;
      changed: boolean; // 已在订阅里时 add 不改动
      overridden: string[]; // 对该场景有技能覆盖、此次修改对其不生效的 Agent
    } & GroupResult<{ status: 'ok'; sync: SyncResult }>);

class EditAbort extends Error {
  constructor(readonly result: SceneEditResult) {
    super(result.status);
  }
}

function agentView(m: SceneModelState, ctx: AgentContext) {
  const a = m.agents[ctx.adapter.name];
  return a ? legacyViewFrom(m.workbench, a.config) : readConfig(ctx);
}

export function editSceneModel(t: TargetOptions, action: 'add' | 'remove', skill: string, opts: SceneEditOptions = {}): SceneEditResult {
  const targets = resolveTargets(t);
  const override = Boolean(opts.override);
  if (override && !targets.explicit) return { status: 'override-needs-agent' };
  const root = t.projectRoot;
  if (opts.project && !root) return { status: 'no-project-root' };
  const { name, range } = parseDep(skill);
  const self = targets.agents[0]; // --override 时即显式 Agent

  // 目标场景：--scene；项目追加且项目已固定时用固定场景；否则各目标 Agent 的当前场景（不同则要求指定）
  const sceneOf = (m: SceneModelState): string => {
    if (opts.scene !== undefined) return opts.scene;
    if (opts.project && root && hasProjectConfig(root)) {
      const pinned = loadProjectConfig(root).scene;
      if (pinned) return pinned;
    }
    const actives: Record<string, string> = {};
    // 还没有配置的 Agent（例如显式指定、未检测到）当前场景为 general，与新建配置相同
    for (const a of targets.agents) actives[a] = m.agents[a]?.config.active_scene ?? 'general';
    const distinct = [...new Set(Object.values(actives))];
    if (distinct.length !== 1) throw new EditAbort({ status: 'scene-ambiguous', scenes: actives });
    return distinct[0];
  };
  const current = (m: SceneModelState, scene: string): string[] => {
    if (opts.project) return loadProjectConfigOrDefault(root!).scenes[scene]?.project ?? [];
    if (override) return agentEffective(m, self, scene)?.skills ?? [];
    return m.workbench.scenes[scene]?.skills ?? [];
  };
  const has = (list: string[]) => list.some((x) => parseDep(x).name === name);

  const check = (m: SceneModelState): string => {
    const scene = sceneOf(m);
    if (!m.workbench.scenes[scene]) throw new EditAbort({ status: 'scene-missing', scene });
    if (action === 'add') {
      // 任一目标 Agent 的注册表里有满足范围的版本即可
      const versions = targets.agents.flatMap((a) =>
        registrySkills(contextFor(t, a), agentView(m, contextFor(t, a)))
          .filter((x) => x.name === name)
          .map((x) => x.version),
      );
      if (!versions.length) throw new EditAbort({ status: 'skill-missing', skill: name });
      if (!versions.some((v) => satisfies(v, range))) throw new EditAbort({ status: 'range-unsatisfied', skill: name, range, versions: [...new Set(versions)] });
    } else if (!has(current(m, scene))) {
      throw new EditAbort({ status: 'not-subscribed', skill: name, scene });
    }
    return scene;
  };

  try {
    const gate = migrationGate(contextFor(t, self), action, {}, (_v, m) => void check(m));
    if (gate.status === 'migration-required') return { status: 'migration-required' };
    const edit = mutateSceneModel(t, (m) => {
      const scene = check(m); // 持锁后再校验一次
      const list = current(m, scene);
      const next = action === 'add' ? (has(list) ? list : [...list, skill]) : list.filter((x) => parseDep(x).name !== name);
      const changed = next.length !== list.length;
      if (changed) {
        if (opts.project) {
          const cfg = loadProjectConfigOrDefault(root!);
          cfg.scenes[scene] = { project: next };
          saveProjectConfig(root!, cfg);
        } else if (override) {
          const c = m.agents[self].config;
          c.overrides[scene] = { ...c.overrides[scene], skills: next };
        } else m.workbench.scenes[scene].skills = next;
      }
      const overridden =
        opts.project || override
          ? []
          : Object.values(m.agents)
              .filter((a) => a.config.overrides[scene]?.skills)
              .map((a) => a.agent);
      return { scene, changed, overridden };
    });
    // 只同步确实不一致的 Agent：视图已一致时跳过（不备份、不复制）。项目范围与覆盖路径保持整体同步。
    const idle: SyncResult = { missingProjectConfig: false, blocked: false, warnings: [], errors: [], logs: [] };
    const skipClean = !opts.project && !override;
    const groups = runForAgents(
      t,
      (ctx) => ({ status: 'ok' as const, sync: skipClean && viewInSync(ctx) ? idle : syncScene(ctx, { prune: false, dryRun: false }) }),
      targets,
    );
    return {
      status: 'ok',
      action,
      skill: name,
      scene: edit.scene,
      scope: opts.project ? 'project' : 'global',
      override,
      changed: edit.changed,
      overridden: edit.overridden,
      ...groups,
    };
  } catch (e) {
    if (e instanceof EditAbort) return e.result;
    throw e;
  }
}

function loadProjectConfigOrDefault(root: string) {
  return hasProjectConfig(root) ? loadProjectConfig(root) : { inherit_global: true, scenes: {} as Record<string, { project: string[] }> };
}

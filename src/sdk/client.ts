// SDK client（design D2）：按 Agent 与项目实例化，方法同步返回结构化结果，不输出文字、不读 process.cwd()。
//
// 稳定性：agent / sync / settings 分组稳定；scene / registry / harness / mcp / doctor 为 @experimental，
// 后续变更（scene-model、registry-foundation）会重写。links 分组（稳定）在 C5 加入。
// 本层不在加载时读取进程全局（守卫见 test/static-guards.test.ts）。

import {
  addHarnessScene,
  addHarnessSceneMcp,
  listHarnessScenes,
  removeHarnessScene,
  removeHarnessSceneMcp,
  restoreHarnessScene,
  setHarnessSceneModel,
  useHarnessScene,
} from '../service/harness-scene.js';
import type { HarnessSceneAddResult, HarnessSceneEditResult, HarnessSceneStep } from '../service/harness-scene.js';
import { agentList, setAgentPath } from '../service/agent-admin.js';
import type { AgentListResult, SetAgentPathResult } from '../service/agent-admin.js';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { detectAdapters } from '../adapters/detect.js';
import type { AgentDetection } from '../adapters/detect.js';
import { drivesDefault, evidenceLabel, surfacesOf } from '../adapters/evidence.js';
import { allAdapters, toLegacyProfile } from '../adapters/load.js';
import type { EvidenceLevel, Surface } from '../adapters/schema.js';
import type { DoctorFinding } from '../doctor.js';
import type { ProjectResult } from '../harness.js';
import { atRoot, readConfig } from '../service/context.js';
import { restoreHarness, useHarness } from '../service/harness.js';
import type { HarnessStep, RestoreHarnessResult } from '../service/harness.js';
import {
  addHarness,
  addHarnessMcp,
  listHarnesses,
  removeHarness,
  removeHarnessMcp,
  setHarnessModel,
  setHarnessScene,
} from '../service/harness-admin.js';
import type {
  AddHarnessMcpResult,
  AddHarnessResult,
  HarnessEditResult,
  HarnessListResult,
} from '../service/harness-admin.js';
import { installSkills, uninstallSkill, updateSkills } from '../service/lifecycle.js';
import type {
  InstallOptions,
  InstallResult,
  UninstallOptions,
  UninstallResult,
  UpdateOptions,
  UpdateResult,
} from '../service/lifecycle.js';
import { addDefinition, editDefinition, listDefinitions, removeDefinition } from '../service/mcp.js';
import type { AddDefinitionResult, EditDefinitionResult, EditPatch, McpListEntry, RemoveDefinitionResult } from '../service/mcp.js';
import type { McpLibraryDef } from '../scenes/workbench.js';
import {
  effectiveSkills,
  bootstrap,
  importRegistry,
  runDoctor,
  skillOverview,
  whySkill,
} from '../service/registry.js';
import type { BootstrapResult, EffectiveResult, ImportResult, SkillOverview, WhyHit } from '../service/registry.js';
import { findOrphans } from '../service/orphans.js';
import { listBackups, restoreBackup } from '../service/backups.js';
import type { BackupListEntry, RestoreResult } from '../service/backups.js';
import { checkHealth, fixHealth } from '../service/health.js';
import { migrateRollback, migrateRun } from '../service/migrate.js';
import { migrationGate } from '../service/migration.js';
import { listProjects, registerProject, unregisterProject } from '../service/projects.js';
import type { ProjectEditResult, ProjectListResult } from '../service/projects.js';
import { sceneAdd, sceneAddMcp, sceneCapture, sceneExport, sceneImport, sceneList, sceneRemove, sceneRemoveMcp, sceneRename, sceneSetModel, sceneShow } from '../service/scenes.js';
import type { CaptureOptions, CaptureResult, SceneExportOptions, SceneExportResult, SceneImportOptions, SceneImportResult } from '../service/scenes.js';
import type { SceneListResult, SceneShowResult } from '../service/scenes.js';
import type { MigrateOptions, MigrateResult, RollbackResult } from '../service/migrate.js';
import type { HealthFixResult, HealthReport } from '../service/health.js';
import { listInventory, whyInventory } from '../service/inventory.js';
import type { InventoryOptions, InventoryResult, WhyResult } from '../service/inventory.js';
import type { Orphan } from '../service/orphans.js';
import { configGet, configSet, getSettings, setSettings, stateOverview } from '../service/settings.js';
import type { ConfigGetResult, ConfigSetResult, Settings, StateOverview } from '../service/settings.js';
import {
  addGlobal,
  addProject,
  addScene,
  removeGlobal,
  removeProject,
  removeScene,
  legacyWrites,
  sceneModelExists,
  setActiveScene,
} from '../service/subscriptions.js';
import type { FileResult } from '../projection/target.js';
import type { AddSceneResult } from '../service/subscriptions.js';
import { linksStatus } from '../service/links.js';
import type { LinksStatusResult } from '../service/links.js';
import { syncScene } from '../service/sync.js';
import type { SyncOptions, SyncResult } from '../service/sync.js';
import type { MCPDefinition } from '../types.js';
import { buildContext } from './context.js';
import type { AgentContext, AgentPaths, BuildContextOptions } from './context.js';
import { labeledAction, toActions } from './result.js';
import type { Action } from './result.js';

export type CreateClientOptions = BuildContextOptions;

// ---- agent ----

export interface SurfaceStatus {
  surface: Surface;
  level: EvidenceLevel | 'missing';
  label: string; // 已实测 / 官方文档 / 官方源码 / 待复核 / 待验证 / 无此能力 / 缺少证据
  drivesDefault: boolean;
  source?: string;
}

export interface AgentInfo {
  name: string;
  displayName: string;
  aliases: string[];
  paths: AgentPaths;
  projectRoot: string | null;
  surfaces: SurfaceStatus[];
  warnings: string[];
}

// 改变配置目录的环境变量：当前版本只告警，不跟随（design D1）。
const CUSTOM_DIR_VARS = ['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR'] as const;

function agentInfo(ctx: AgentContext): AgentInfo {
  const a = ctx.adapter;
  const surfaces: SurfaceStatus[] = surfacesOf(a).map((surface) => {
    const ev = a.evidence[surface];
    if (!ev) return { surface, level: 'missing', label: '缺少证据', drivesDefault: false };
    return { surface, level: ev.level, label: evidenceLabel(ev), drivesDefault: drivesDefault(ev.level), source: ev.source };
  });

  const warnings: string[] = [];
  for (const v of CUSTOM_DIR_VARS) {
    const value = ctx.env[v];
    if (value) warnings.push(`检测到自定义配置目录 ${v}=${value}，当前版本不跟随，仍使用默认路径`);
  }
  // 其他 Agent 已有的配置：按检测选择默认 Agent 后，原先默认 Agent 的订阅不会静默消失
  const seen = new Set([ctx.paths.configFile]);
  for (const other of allAdapters(ctx.home)) {
    if (other.name === a.name) continue;
    const file = join(toLegacyProfile(other, ctx.home).configDir, 'config.toml');
    if (seen.has(file)) continue;
    seen.add(file);
    if (existsSync(file)) warnings.push(`存在 ${other.name} 的配置：${file}`);
  }

  return {
    name: a.name,
    displayName: a.displayName,
    aliases: a.aliases,
    paths: ctx.paths,
    projectRoot: ctx.projectRoot ?? null,
    surfaces,
    warnings,
  };
}

// ---- sync ----

export interface SyncRunResult extends SyncResult {
  actions: Action[]; // logs 的结构化形式（同序；带 label 的条目对应两参数形式）
}

export function withActions(r: SyncResult): SyncRunResult {
  const actions = r.restore
    ? toActions(r.restore.lines)
    : r.logs.map((e) => (Array.isArray(e) ? labeledAction(e[0], e[1]) : toActions([e])[0]));
  return { ...r, actions };
}

// ---- harness ----

// harness 投影的结果：与低层 ProjectResult 同字段（target、backup 等），只是 actions 为结构化条目。
export type ProjectionResult = Omit<ProjectResult, 'actions'> & { actions: Action[] };

export type ClientHarnessStep =
  | Extract<HarnessStep, { kind: 'scene' } | { kind: 'mcp-skipped' }>
  | { kind: 'sync'; dryRun: boolean; result: SyncRunResult }
  | { kind: 'mcp' | 'model'; result: ProjectionResult }
  | { kind: 'projection'; results: Array<Omit<FileResult, 'actions'> & { actions: Action[] }>; warnings: string[] }; // scene-model：按目标文件的投影

export type HarnessUseResult = { status: 'missing' } | { status: 'migration-required' } | { status: 'ok'; steps: ClientHarnessStep[] };

export function projection(r: ProjectResult): ProjectionResult {
  return { ...r, actions: toActions(r.actions) };
}

function clientStep(step: HarnessSceneStep): ClientHarnessStep {
  switch (step.kind) {
    case 'projection':
      return { kind: 'projection', warnings: step.warnings, results: step.results.map((r) => ({ ...r, actions: toActions(r.actions) })) };
    case 'sync':
      return { kind: 'sync', dryRun: step.dryRun, result: withActions(step.result) };
    case 'mcp':
    case 'model':
      return { kind: step.kind, result: projection(step.result) };
    default:
      return step;
  }
}

// ---- scene ----

export type SubscriptionResult =
  | { status: 'no-project-root' }
  // not-subscribed：移除的技能原本不在该场景的订阅里（配置照旧保存、视图照旧同步，文字输出与 ok 相同）
  | { status: 'ok' | 'not-subscribed'; scene: string; scope: 'global' | 'project'; sync: SyncRunResult };

export interface SceneList {
  active: string;
  scenes: string[];
}

// ---- Client ----

export interface Client {
  /** 本 client 的上下文（只读）。 */
  readonly context: AgentContext;

  /** 稳定：同一个 Agent、换一个项目根的 client（不重新读取 agents.toml）。 */
  withProjectRoot(projectRoot: string | undefined): Client;

  /** 稳定 */
  agent: {
    info(): AgentInfo;
    detect(): AgentDetection[];
  };

  /** @experimental scene-model：config get/set、agent list、agent set-path。 */
  config: {
    get(key?: string): ConfigGetResult;
    set(key: string, value: string): ConfigSetResult;
    agents(): AgentListResult;
    setAgentPath(agent: string, facet: string, path: string): SetAgentPathResult;
  };

  /** 稳定 */
  sync: {
    run(opts: Omit<SyncOptions, 'restore'>): SyncRunResult;
    restore(backupPath: string, scope?: 'global' | 'project'): SyncRunResult;
  };

  /** 稳定：视图链接状态（link / dangling / copy / copy-stale / foreign / missing）。 */
  links: {
    status(scope?: 'global' | 'project'): LinksStatusResult;
  };

  /** 稳定 */
  settings: {
    get(): Settings;
    set(patch: Partial<Settings>): Settings;
    /** @experimental 状态概览（含场景、harness、MCP 数量），供桌面端首页使用。 */
    overview(): StateOverview;
  };

  /** @experimental scene-model 变更会重写场景与订阅的模型。 */
  scene: {
    list(): SceneList;
    setActive(name: string): string;
    use(name: string): SyncRunResult;
    create(name: string): AddSceneResult;
    delete(name: string): void;
    add(skill: string, opts?: { project?: boolean; scene?: string }): SubscriptionResult;
    /** alwaysSave：场景不存在时也写回配置（桌面端的现有行为）。 */
    remove(skill: string, opts?: { project?: boolean; scene?: string; alwaysSave?: boolean }): SubscriptionResult;
    effective(): EffectiveResult;
    overview(): SkillOverview;
    why(skill: string): WhyHit[];
    // ---- scene-model 场景管理（共享场景）。上面的 list/create/delete/add/remove 在桌面端适配（任务 7.4）前保持旧含义。----
    listScenes(): SceneListResult;
    show(name: string): SceneShowResult;
    addScene(name: string, opts?: { from?: string }): ReturnType<typeof sceneAdd>;
    removeScene(name: string): ReturnType<typeof sceneRemove>;
    rename(from: string, to: string): ReturnType<typeof sceneRename>;
    /** override：只改本 Agent 的覆盖。 */
    setModel(name: string, opts: { tier: string; override?: boolean }): ReturnType<typeof sceneSetModel>;
    addMcp(name: string, mcp: string, opts?: { override?: boolean }): ReturnType<typeof sceneAddMcp>;
    capture(name: string, opts: CaptureOptions): CaptureResult;
    export(name: string, opts?: SceneExportOptions): SceneExportResult;
    import(text: string, opts?: SceneImportOptions): SceneImportResult;
    removeMcp(name: string, mcp: string, opts?: { override?: boolean }): ReturnType<typeof sceneRemoveMcp>;
  };

  /** @experimental */
  registry: {
    /** 首次引导：全局配置不存在时创建，返回检测到的 Agent。不吸入技能。 */
    init(): BootstrapResult;
    /** 把当前 Agent 的全局视图（或项目视图）里的技能导入注册表。原 init 的行为。 */
    import(opts: { apply: boolean; projectOnly?: boolean }): ImportResult;
    /** 以注册表为主的清单：每个版本的来源、选中它的场景、在各个检测到的 Agent 视图里的状态。只读。 */
    list(opts?: InventoryOptions): InventoryResult;
    /** 一个技能的各版本与来源、订阅它的场景（全部共用注册表的 Agent 与当前项目）、各 Agent 视图里的状态、依赖关系。只读。 */
    why(name: string): WhyResult;
    /** 不被任何场景选中的版本（共用注册表的全部 Agent 与当前项目）。只读，从不删除。 */
    orphans(): Orphan[];
    /** 从本地目录、ZIP 文件（须为绝对路径）、ZIP 地址或 GitHub 公开仓库安装。默认只预览，apply 才写入。异步：远程来源需要下载。 */
    install(opts: InstallOptions): Promise<InstallResult>;
    /** 卸载一个版本：检查全部共用注册表的 Agent 的订阅，备份后移出注册表。默认只预览。 */
    uninstall(opts: UninstallOptions): UninstallResult;
    /** 检查有来源记录的技能是否有更新；apply 时只更新点名的技能。异步：GitHub 来源需要下载。 */
    update(opts: UpdateOptions): Promise<UpdateResult>;
  };

  /**
   * @experimental
   * @deprecated harness 已并入场景（scene-model）：方法名保留，已迁移时内部改为对场景的封装；改用 scene 分组与 createWorkbench().use。
   */
  harness: {
    list(): HarnessListResult;
    use(name: string, opts?: { dryRun?: boolean }): HarnessUseResult;
    restore(name: string): RestoreHarnessResult;
    /** 已迁移时新建场景；scene 参数被忽略（结果的 ignoredScene）。 */
    add(name: string, opts?: { scene?: string }): AddHarnessResult | HarnessSceneAddResult;
    remove(name: string): HarnessEditResult | HarnessSceneEditResult;
    /** 已迁移时返回 deprecated：harness 已并入场景，不再绑定其他场景。 */
    setScene(name: string, scene: string): HarnessEditResult | HarnessSceneEditResult;
    setModel(name: string, model: string): HarnessEditResult | HarnessSceneEditResult;
    addMcp(name: string, mcp: string, opts?: { requireDefined?: boolean }): AddHarnessMcpResult | HarnessSceneEditResult;
    removeMcp(name: string, mcp: string): HarnessEditResult | HarnessSceneEditResult;
  };

  /** @experimental */
  mcp: {
    list(): McpListEntry[];
    /** server_name 只在共享定义库（已迁移）中保存。 */
    add(def: MCPDefinition | McpLibraryDef): AddDefinitionResult;
    remove(name: string, opts?: { force?: boolean }): RemoveDefinitionResult;
    /** scene-model：只改给出的字段；需要共享定义库（已迁移）。 */
    edit(name: string, patch: EditPatch): EditDefinitionResult;
  };

  /** @experimental 统一的备份列出与恢复：视图、MCP 与模型投影、技能卸载与更新。 */
  backups: {
    /** 全部备份，从新到旧，带当次序号与稳定 ID。只读。 */
    list(): BackupListEntry[];
    /** 按序号或 ID 恢复。默认只预览；apply 时先备份当前内容再恢复。 */
    restore(ref: string, opts: { apply: boolean }): RestoreResult;
  };

  /** @experimental */
  doctor: {
    /** 依赖扫描：正文里提到、却没有在 depends_on 声明的技能。桌面端的 doctor 接口用它，结构不变。 */
    run(): DoctorFinding[];
    /** 健康检查：配置、注册表、视图、检出投影与依赖扫描。只读，不抛出解析错误。 */
    check(): HealthReport;
    /** 安全修复：先备份视图，再重建悬空链接、重新复制过期副本（仅限解析结果里且注册表版本存在的条目），最后复查。不删除，不改配置与注册表。 */
    fix(): HealthFixResult;
  };

  /** @experimental scene-model：把旧配置迁移到场景模型（默认预览）与回退最近一次迁移。 */
  migrate: {
    run(opts?: MigrateOptions): MigrateResult;
    rollback(opts?: { apply?: boolean }): RollbackResult;
    /** 尚未迁移（或迁移无法进行）时给读命令的提示；已迁移或没有可迁移的内容时为 undefined。不写任何文件（崩溃恢复除外）。 */
    notice(): string | undefined;
  };

  /** @experimental scene-model：项目登记表（只记路径；路径不存在的条目标出，不自动删除）。 */
  projects: {
    list(): ProjectListResult;
    add(path: string): ProjectEditResult;
    remove(path: string): ProjectEditResult;
  };
}

export function createClient(opts: CreateClientOptions): Client {
  return clientFor(buildContext(opts));
}

// 用已有上下文创建 client（入口在迁移期用兼容层的默认上下文时使用）。
export function clientFor(ctx: AgentContext): Client {
  const root = ctx.projectRoot;
  const globalCtx = atRoot(ctx, undefined);
  const legacy = () => legacyWrites(ctx);

  function subscription(
    action: 'add' | 'remove',
    skill: string,
    o: { project?: boolean; scene?: string; alwaysSave?: boolean } = {},
  ): SubscriptionResult {
    const scene = o.scene ?? readConfig(ctx).active_scene;
    if (o.project) {
      if (!root) return { status: 'no-project-root' };
      const had = action === 'add' ? (addProject(root, skill, scene), true) : removeProject(root, skill, scene, { alwaysSave: o.alwaysSave });
      return {
        status: had ? 'ok' : 'not-subscribed',
        scene,
        scope: 'project',
        sync: withActions(syncScene(ctx, { prune: false, dryRun: false, projectOnly: true })),
      };
    }
    const had = action === 'add' ? (addGlobal(ctx, skill, scene), true) : removeGlobal(ctx, skill, scene, { alwaysSave: o.alwaysSave });
    return {
      status: had ? 'ok' : 'not-subscribed',
      scene,
      scope: 'global',
      sync: withActions(syncScene(ctx, { prune: false, dryRun: false, globalOnly: true })),
    };
  }

  return {
    context: ctx,
    withProjectRoot: (projectRoot) => (projectRoot === root ? clientFor(ctx) : clientFor(atRoot(ctx, projectRoot))),
    agent: {
      info: () => agentInfo(ctx),
      detect: () => detectAdapters(allAdapters(ctx.home), { home: ctx.home, platform: ctx.platform, env: ctx.env }),
    },
    links: {
      status: (scope) => linksStatus(ctx, scope),
    },
    config: {
      get: (key) => configGet(ctx, key),
      set: (key, value) => configSet(ctx, key, value),
      agents: () => agentList(ctx),
      setAgentPath: (agent, facet, path) => setAgentPath(ctx, agent, facet, path),
    },
    sync: {
      run: (o) => withActions(syncScene(ctx, o)),
      restore: (backupPath, scope = 'global') =>
        withActions(
          syncScene(scope === 'project' ? ctx : globalCtx, {
            prune: false,
            dryRun: false,
            projectOnly: scope === 'project',
            restore: backupPath,
          }),
        ),
    },
    settings: {
      get: () => getSettings(ctx),
      set: (patch) => setSettings(ctx, patch),
      overview: () => stateOverview(ctx),
    },
    scene: {
      list: () => {
        const cfg = readConfig(ctx);
        return { active: cfg.active_scene, scenes: Object.keys(cfg.scenes) };
      },
      setActive: (name) => setActiveScene(ctx, name),
      use: (name) => {
        setActiveScene(ctx, name);
        return withActions(syncScene(ctx, { prune: false, dryRun: false }));
      },
      create: (name) => addScene(ctx, name),
      delete: (name) => removeScene(ctx, name),
      add: (skill, o) => subscription('add', skill, o),
      remove: (skill, o) => subscription('remove', skill, o),
      effective: () => effectiveSkills(ctx),
      overview: () => skillOverview(ctx),
      why: (skill) => whySkill(ctx, skill),
      listScenes: () => sceneList(ctx),
      show: (name) => sceneShow(ctx, name),
      addScene: (name, o = {}) => sceneAdd(ctx, name, o),
      removeScene: (name) => sceneRemove(ctx, name),
      rename: (from, to) => sceneRename(ctx, from, to),
      setModel: (name, o) => sceneSetModel(ctx, name, o),
      addMcp: (name, mcp, o = {}) => sceneAddMcp(ctx, name, mcp, o),
      capture: (name, o) => sceneCapture(ctx, name, o),
      export: (name, o = {}) => sceneExport(ctx, name, o),
      import: (text, o = {}) => sceneImport(ctx, text, o),
      removeMcp: (name, mcp, o = {}) => sceneRemoveMcp(ctx, name, mcp, o),
    },
    registry: {
      init: () => bootstrap(ctx),
      import: (o) => importRegistry(ctx, { apply: o.apply, projectOnly: Boolean(o.projectOnly) }),
      list: (o) => listInventory(ctx, o),
      why: (name) => whyInventory(ctx, name),
      orphans: () => findOrphans(ctx),
      install: (o) => installSkills(ctx, o),
      uninstall: (o) => uninstallSkill(ctx, o),
      update: (o) => updateSkills(ctx, o),
    },
    // scene-model：harness 是对场景的封装（过期别名，任务 7.3）；尚未迁移时由各写入先过触发表（任务 7.8）。
    // 只有内部的旧写入模式（SKILLS_LEGACY_WRITES，测试构造迁移前配置用）沿用旧实现。
    harness: {
      list: () => (legacy() ? listHarnesses(ctx) : listHarnessScenes(ctx)),
      use: (name, o = {}) => {
        const steps: ClientHarnessStep[] = [];
        const onStep = (s: HarnessSceneStep) => steps.push(clientStep(s));
        const r = legacy()
          ? useHarness(ctx, name, { dryRun: Boolean(o.dryRun), onStep })
          : useHarnessScene(ctx, name, { dryRun: Boolean(o.dryRun), onStep });
        return r.status === 'ok' ? { status: 'ok', steps } : r;
      },
      restore: (name) => (sceneModelExists(ctx.home) ? restoreHarnessScene(ctx, name) : restoreHarness(ctx, name)),
      add: (name, o = {}) => (legacy() ? addHarness(ctx, name, o.scene) : addHarnessScene(ctx, name, o.scene)),
      remove: (name) => (legacy() ? removeHarness(ctx, name) : removeHarnessScene(ctx, name)),
      setScene: (name, scene) => (legacy() ? setHarnessScene(ctx, name, scene) : { status: 'deprecated' as const }),
      setModel: (name, model) => (legacy() ? setHarnessModel(ctx, name, model) : setHarnessSceneModel(ctx, name, model)),
      addMcp: (name, mcp, o) => (legacy() ? addHarnessMcp(ctx, name, mcp, o) : addHarnessSceneMcp(ctx, name, mcp)),
      removeMcp: (name, mcp) => (legacy() ? removeHarnessMcp(ctx, name, mcp) : removeHarnessSceneMcp(ctx, name, mcp)),
    },
    mcp: {
      list: () => listDefinitions(ctx),
      add: (def) => addDefinition(ctx, def),
      remove: (name, o = {}) => removeDefinition(ctx, name, o),
      edit: (name, patch) => editDefinition(ctx, name, patch),
    },
    backups: {
      list: () => listBackups(ctx),
      restore: (ref, o) => restoreBackup(ctx, ref, { apply: o.apply }),
    },
    doctor: {
      run: () => runDoctor(ctx),
      check: () => checkHealth(ctx),
      fix: () => fixHealth(ctx),
    },
    migrate: {
      run: (o = {}) => migrateRun(ctx, o),
      rollback: (o = {}) => migrateRollback(ctx, o),
      notice: () => migrationGate(ctx, 'list').notice,
    },
    projects: {
      list: () => listProjects(ctx),
      add: (path) => registerProject(ctx, path),
      remove: (path) => unregisterProject(ctx, path),
    },
  };
}

// 注册表相关流程（init、import、技能列表、why、孤立版本）与依赖扫描（doctor）。
// 原先在 index.ts 与 electron/api.ts 各写一份；这里只返回数据，入口按各自文字渲染。
// 写入顺序与原实现一致：建 registry → （全局）建配置 → 吸入 → 并表旧的专属 registry → （项目）建 .skills.toml。
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { detectAdapters } from '../adapters/detect.js';
import { allAdapters, toLegacyProfile } from '../adapters/load.js';
import { loadProjectConfig, projectConfigPath, saveProjectConfig } from '../config.js';
import { doctor } from '../doctor.js';
import type { DoctorFinding } from '../doctor.js';
import { ensureRegistry, migrateLegacyRegistries, planMigrate, runMigrate } from '../registry.js';
import type { MigratePlan } from '../registry.js';
import { hashTree } from '../registry/hash.js';
import { updateSources } from '../registry/sources.js';
import type { SourceRecord } from '../registry/sources.js';
import { resolveContext } from '../resolver.js';
import type { ResolveContextResult } from '../resolver.js';
import type { AgentContext } from '../sdk/context.js';
import type { ResolvedSkill } from '../types.js';
import { mutateSceneModel } from '../scenes/model-write.js';
import { migrationGate } from './migration.js';
import type { GateResult } from './migration.js';
import { sceneModelExists } from './subscriptions.js';
import {
  computeContext,
  hasProjectConfig,
  projectViewOf,
  readConfig,
  registryDirOf,
  registrySkills,
  writeConfig,
} from './context.js';

// ---- import（原 init 的预览与吸入）----

export interface ImportApplied {
  createdConfig?: string; // 新建的全局配置路径
  migrated: string[]; // runMigrate 的逐条记录
  legacy: string[]; // 并表旧的专属 registry 的逐条记录
  createdProjectConfig: boolean;
  addedToGeneral?: string[]; // scene-model：加入 general 的技能名（已在场景模型里时）
}

export type ImportResult =
  | { status: 'no-project-root' }
  | {
      status: 'ok';
      projectOnly: boolean;
      source: string;
      registry: string;
      plans: MigratePlan[];
      applied?: ImportApplied; // 只有 apply 时存在
    };

// 全局配置不存在时创建含 general 场景的配置，返回新建的路径。
function ensureGlobalConfig(ctx: AgentContext): string | undefined {
  if (existsSync(ctx.paths.configFile)) return undefined;
  writeConfig(ctx, {
    active_scene: 'general',
    mode: 'lenient',
    link: 'symlink',
    share_registry: true,
    scenes: { general: { global: [] } },
  });
  return ctx.paths.configFile;
}

// ---- init：只做首次引导，不吸入技能 ----

export interface BootstrapResult {
  status: 'ok';
  created: boolean; // 本次是否新建了全局配置
  configFile: string;
  agents: string[]; // 检测到的 Agent
}

// 本次迁移是否新建了当前 Agent 的配置（迁移前不存在）
function migratedNew(ctx: AgentContext, g: GateResult): boolean {
  return Boolean(g.migration?.agents.some((a) => a.agent === ctx.adapter.name && a.created));
}

export function bootstrap(ctx: AgentContext): BootstrapResult {
  // scene-model（任务 7.1、7.8）：先经迁移入口（自动迁移、新检测到的 Agent 增量纳入）；本 Agent 的配置由迁移新建时同样算“新建”
  const createdByMigration = migratedNew(ctx, migrationGate(ctx, 'init'));
  const created = ensureGlobalConfig(ctx) !== undefined || createdByMigration;
  const agents = detectAdapters(allAdapters(ctx.home), { home: ctx.home, platform: ctx.platform, env: ctx.env })
    .filter((d) => d.installed)
    .map((d) => d.name);
  return { status: 'ok', created, configFile: ctx.paths.configFile, agents };
}

export function importRegistry(
  ctx: AgentContext,
  opts: { apply: boolean; projectOnly: boolean; now?: Date },
): ImportResult {
  const { apply, projectOnly } = opts;
  const root = projectOnly ? ctx.projectRoot : undefined;
  if (projectOnly && !root) return { status: 'no-project-root' };
  const source = projectOnly && root ? projectViewOf(ctx, root) : ctx.paths.viewDir;
  const plans = planMigrate(source, registryDirOf(ctx));
  const registry = registryDirOf(ctx);
  const base = { status: 'ok' as const, projectOnly, source, registry, plans };
  if (!apply) return base;

  // scene-model（任务 7.1）：先经迁移入口；已在场景模型里时，导入的技能加入 general（不再有“空订阅 = 全部”）
  const gate = migrationGate(ctx, 'import', { apply: true });
  const sceneModel = gate.status !== 'migration-required' && sceneModelExists(ctx.home);
  ensureRegistry(registryDirOf(ctx));
  const applied: ImportApplied = { migrated: [], legacy: [], createdProjectConfig: false };
  if (!projectOnly) {
    const createdConfig = ensureGlobalConfig(ctx) ?? (migratedNew(ctx, gate) ? ctx.paths.configFile : undefined);
    if (createdConfig) applied.createdConfig = createdConfig;
  }
  applied.migrated = runMigrate(plans, false, registryDirOf(ctx));
  // 本次复制进来的版本记入来源索引（kind = import）；已存在而跳过的不记
  const installedAt = (opts.now ?? new Date()).toISOString();
  const records: SourceRecord[] = [];
  for (const p of plans) {
    if (p.exists) continue;
    const tree = hashTree(p.to);
    if (!tree.ok) continue; // 含链接的目录无法给出树哈希：不记录，之后显示为“来源未记录”
    records.push({ name: p.name, version: p.version, kind: 'import', location: p.from, subpath: '', hash: tree.hash, installedAt });
  }
  if (records.length > 0) {
    const keys = new Set(records.map((r) => `${r.name}@${r.version}`));
    updateSources(registry, (current) => [...current.filter((r) => !keys.has(`${r.name}@${r.version}`)), ...records]);
  }
  // 共享模式（默认）：把各 Agent 专属 registry 的存量并入共享 registry
  const cfg = readConfig(ctx);
  const profiles = allAdapters(ctx.home).map((a) => toLegacyProfile(a, ctx.home));
  applied.legacy = migrateLegacyRegistries(false, cfg, registryDirOf(ctx, cfg), profiles);
  if (sceneModel && !projectOnly && plans.length) {
    const names = [...new Set(plans.map((p) => p.name))];
    mutateSceneModel({ home: ctx.home, env: ctx.env, platform: ctx.platform }, (m) => {
      const general = m.workbench.scenes.general;
      const have = new Set(general.skills.map((s) => s.split('@')[0]));
      const add = names.filter((n) => !have.has(n));
      if (add.length) general.skills = [...general.skills, ...add];
      applied.addedToGeneral = add;
    });
  }
  if (projectOnly && root && !existsSync(projectConfigPath(root))) {
    saveProjectConfig(root, {
      name: root.split('/').pop(),
      inherit_global: true,
      scenes: { [readConfig(ctx).active_scene]: { project: plans.map((p) => `${p.name}@${p.version}`) } },
    });
    applied.createdProjectConfig = true;
  }
  return { ...base, applied };
}

// ---- 解析结果（list / 桌面端技能页）----

export interface EffectiveResult {
  agent: string;
  activeScene: string;
  mode: 'strict' | 'lenient';
  context: ResolveContextResult;
}

// 命令行 list 使用：不记录来源配置（与现状一致）。
export function effectiveSkills(ctx: AgentContext, opts: { withSource?: boolean } = {}): EffectiveResult {
  const cfg = readConfig(ctx);
  return {
    agent: ctx.adapter.name,
    activeScene: cfg.active_scene,
    mode: cfg.mode,
    context: computeContext(ctx, cfg, opts),
  };
}

export interface SkillBrief {
  name: string;
  version: string;
  scope: ResolvedSkill['scope'];
}

export interface SkillOverview {
  global: SkillBrief[];
  project: SkillBrief[];
  effective: SkillBrief[];
  warnings: string[];
  errors: string[];
  registry: Array<{ name: string; version: string; subscribed: boolean }>;
}

const brief = (s: ResolvedSkill): SkillBrief => ({ name: s.name, version: s.version, scope: s.scope });

// 桌面端技能页：三组解析结果加 registry 全量与订阅标记。
export function skillOverview(ctx: AgentContext): SkillOverview {
  const cfg = readConfig(ctx);
  const context = computeContext(ctx, cfg);
  const registry = registrySkills(ctx);
  const subscribed = new Set([...context.globalSkills, ...context.projectSkills].map((s) => `${s.name}@${s.version}`));
  return {
    global: context.globalSkills.map(brief),
    project: context.projectSkills.map(brief),
    effective: context.effectiveSkills.map(brief),
    warnings: context.warnings,
    errors: context.errors,
    registry: registry.map((s) => ({ name: s.name, version: s.version, subscribed: subscribed.has(`${s.name}@${s.version}`) })),
  };
}

// ---- why ----

export interface WhyHit {
  name: string;
  version: string;
  scope: ResolvedSkill['scope'];
  sourceConfig: string | null;
  dir: string;
  dependsOn: string[];
}

// withSource：桌面端为 true（显示来源配置）；命令行为 false（现状输出“(未知)”，保持不变）。
export function whySkill(ctx: AgentContext, name: string, opts: { withSource?: boolean } = {}): WhyHit[] {
  const context = computeContext(ctx, readConfig(ctx), opts);
  return [...context.globalSkills, ...context.projectSkills]
    .filter((s) => s.name === name)
    .map((h) => ({
      name: h.name,
      version: h.version,
      scope: h.scope,
      sourceConfig: h.sourceConfig ?? null,
      dir: h.dir,
      dependsOn: h.dependsOn,
    }));
}

// ---- doctor（依赖扫描）----

export function runDoctor(ctx: AgentContext): DoctorFinding[] {
  return doctor(registryDirOf(ctx));
}

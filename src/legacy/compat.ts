// 迁移期兼容层（design D1 / D9）：旧的“无参 + 模块常量”签名的唯一落点。
//
// - 低层模块（config / lock / registry / doctor / materialize / harness / resolver）已改为显式接收路径；
//   这里用一个默认上下文把它们包装回旧签名，供尚未改造的调用方（index.ts、electron/api.ts、service/*）使用。
// - 默认上下文按 agent.ts 解析出的 Agent 构造（与改造前完全一致：agent.ts 在加载时读取 --agent / SKILLS_AGENT）。
// - 从 C3 起 service/* 与 sdk/* 不得 import 本文件；从 C4 起运行期代码都不得 import；C6 删除本文件。
//   守卫见 test/static-guards.test.ts（C3 起）。

import { AGENT_NAME } from '../agent.js';
import * as config from '../config.js';
import type { SkillsConfig } from '../config.js';
import * as doctorMod from '../doctor.js';
import * as harness from '../harness.js';
import type { ProjectMcpOptions, ProjectModelOptions, ProjectResult } from '../harness.js';
import * as lock from '../lock.js';
import * as mat from '../materialize.js';
import { allProfiles } from '../profiles.js';
import * as registry from '../registry.js';
import type { MigratePlan } from '../registry.js';
import * as resolver from '../resolver.js';
import { buildContext } from '../sdk/context.js';
import type { AgentContext } from '../sdk/context.js';
import type { HarnessLock, LockEntry, Mode, ResolvedSkill, Scope, SkillMeta } from '../types.js';

let cached: AgentContext | undefined;

// 默认上下文：首次调用时构造并缓存。Agent 名来自 agent.ts（加载时已固定，与改造前一致）。
export function defaultContext(): AgentContext {
  cached ??= buildContext({ agent: AGENT_NAME });
  return cached;
}

const P = defaultContext().paths;

// ---- 旧的路径常量（值与改造前 config.ts 的常量逐项相同，见 test/legacy-compat.test.ts）----
export const REGISTRY_DIR = P.registryDir;
export const VIEW_DIR = P.viewDir;
export const CONFIG_DIR = P.configDir;
export const CONFIG_PATH = P.configFile;
export const LOCK_PATH = P.lockFile;
export const HARNESS_LOCK_PATH = P.harnessLockFile;
export const PROJECT_VIEW_NAME = P.projectViewName;
export const SKILL_MARKER = P.skillMarker;
export const SHARED_REGISTRY_DIR = P.sharedRegistryDir;

// ---- config ----
export function loadConfig(path: string = CONFIG_PATH): SkillsConfig {
  return config.loadConfig(path);
}
export function saveConfig(cfg: SkillsConfig, path: string = CONFIG_PATH): void {
  config.saveConfig(cfg, path);
}
export function resolveRegistryDir(cfg?: SkillsConfig): string {
  return config.resolveRegistryDir(P, cfg ?? loadConfig());
}
export function projectViewDir(projectRoot: string): string {
  return config.projectViewDir(projectRoot, PROJECT_VIEW_NAME);
}

// ---- registry / doctor（每次调用都按当前配置解析 registry 目录，与改造前一致）----
export function ensureRegistry(): void {
  registry.ensureRegistry(resolveRegistryDir());
}
export function listSkills(): SkillMeta[] {
  return registry.listSkills(resolveRegistryDir());
}
export function getSkill(name: string, range = '*'): SkillMeta | undefined {
  return registry.getSkill(resolveRegistryDir(), name, range);
}
export function planMigrate(srcDir: string): MigratePlan[] {
  return registry.planMigrate(srcDir, resolveRegistryDir());
}
export function runMigrate(plans: MigratePlan[], dryRun: boolean): string[] {
  return registry.runMigrate(plans, dryRun, resolveRegistryDir());
}
export function migrateLegacyRegistries(dryRun: boolean): string[] {
  const cfg = loadConfig();
  return registry.migrateLegacyRegistries(dryRun, cfg, resolveRegistryDir(cfg), allProfiles());
}
export function doctor(): doctorMod.DoctorFinding[] {
  return doctorMod.doctor(resolveRegistryDir());
}

// ---- resolver：未传技能列表时按改造前的语义读取 registry ----
export function resolveScene(enabled: string[], mode: Mode, skills?: SkillMeta[]): resolver.ResolveResult {
  return resolver.resolveScene(enabled, mode, skills ?? listSkills());
}
export function resolveContext(
  globalEnabled: string[],
  projectEnabled: string[],
  mode: Mode,
  skills?: SkillMeta[],
  sourceConfig?: { global?: string; project?: string },
): resolver.ResolveContextResult {
  return resolver.resolveContext(globalEnabled, projectEnabled, mode, skills ?? listSkills(), sourceConfig);
}

// ---- lock ----
export function writeLock(
  entries: LockEntry[],
  scene: string,
  mode: Mode,
  path: string = LOCK_PATH,
  scope?: Scope,
  projectRoot?: string,
): void {
  lock.writeLock(entries, scene, mode, path, scope, projectRoot);
}
export function readHarnessLock(path: string = HARNESS_LOCK_PATH): HarnessLock | undefined {
  return lock.readHarnessLock(path);
}
export function writeHarnessLock(l: HarnessLock, path: string = HARNESS_LOCK_PATH): void {
  lock.writeHarnessLock(l, path);
}

// ---- materialize ----
export function backupView(viewDir: string = VIEW_DIR): string {
  return mat.backupView(viewDir);
}
export function materialize(
  skills: ResolvedSkill[],
  link: 'symlink' | 'copy',
  prune: boolean,
  dryRun: boolean,
  viewDir: string = VIEW_DIR,
  marker: string = SKILL_MARKER,
  linkStyle: 'dir' | 'contents' = 'dir',
): string[] {
  return mat.materialize(skills, link, prune, dryRun, viewDir, marker, linkStyle);
}
export function restoreView(bakPath: string, viewDir: string = VIEW_DIR): string[] {
  return mat.restoreView(bakPath, viewDir);
}

// ---- harness ----
export function projectMcp(opts: Omit<ProjectMcpOptions, 'lockPath'> & { lockPath?: string }): ProjectResult {
  return harness.projectMcp({ ...opts, lockPath: opts.lockPath ?? HARNESS_LOCK_PATH });
}
export function projectModel(opts: Omit<ProjectModelOptions, 'lockPath'> & { lockPath?: string }): ProjectResult {
  return harness.projectModel({ ...opts, lockPath: opts.lockPath ?? HARNESS_LOCK_PATH });
}

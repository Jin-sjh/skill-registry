// 服务层的共享辅助：配置读写、registry 目录、解析上下文与锁条目。
// 从 C3 起服务层只经 AgentContext 取路径，不 import 兼容层，不读 process.cwd()；
// 项目根只来自 ctx.projectRoot（由入口显式给出）。
import { existsSync } from 'node:fs';
import { resolveSceneContext } from '../scenes/effective.js';
import {
  activeGlobalEnabled,
  activeProjectEnabled,
  loadProjectConfig,
  projectConfigPath,
  projectViewDir,
  resolveRegistryDir,
  saveConfig,
} from '../config.js';
import type { SkillsConfig } from '../config.js';
import { hashSkillDir } from '../crypto.js';
import { listSkills } from '../registry.js';
import { resolveContext } from '../resolver.js';
import type { ResolveContextResult } from '../resolver.js';
import type { AgentContext } from '../sdk/context.js';
import { SdkError } from '../sdk/errors.js';
import { loadLegacyView, readAgentConfig } from '../scenes/agent-config.js';
import type { ResolvedSkill, SkillMeta } from '../types.js';

// Agent 配置已是新结构（schema 2）：按新模型的语义解析
export function isSceneModelConfig(ctx: AgentContext): boolean {
  try {
    return readAgentConfig(ctx.paths.configFile).kind === 'v2';
  } catch {
    return false;
  }
}

export function hasProjectConfig(root?: string): root is string {
  return Boolean(root && existsSync(projectConfigPath(root)));
}

// 读取经统一加载入口（scene-model 任务 2.6）：schema 1 与不存在时与改动前相同；
// schema 2 时用共享场景定义套用该 Agent 的覆盖，拼出旧形状。
export function readConfig(ctx: AgentContext): SkillsConfig {
  return loadLegacyView(ctx.home, ctx.paths.configFile);
}

// 旧形状只能写回 schema 1 的文件。schema 2 的写入由新的场景命令负责（C3 起接入），
// 在那之前误写会丢掉覆盖与档位预设，所以拒绝。
export function writeConfig(ctx: AgentContext, cfg: SkillsConfig): void {
  if (readAgentConfig(ctx.paths.configFile).kind === 'v2') {
    throw new SdkError('INTERNAL', `该命令尚不支持新结构的配置（schema 2）: ${ctx.paths.configFile}`, { path: ctx.paths.configFile });
  }
  saveConfig(cfg, ctx.paths.configFile);
}

// 当前生效的 registry 目录：随配置里的 share_registry 切换（与改造前每次按当前配置解析一致）。
export function registryDirOf(ctx: AgentContext, cfg: SkillsConfig = readConfig(ctx)): string {
  return resolveRegistryDir(ctx.paths, cfg);
}

export function registrySkills(ctx: AgentContext, cfg: SkillsConfig = readConfig(ctx)): SkillMeta[] {
  return listSkills(registryDirOf(ctx, cfg));
}

export function projectViewOf(ctx: AgentContext, root: string): string {
  return projectViewDir(root, ctx.paths.projectViewName);
}

export function lockEntries(skills: ResolvedSkill[], scene: string) {
  return skills.map((skill) => ({
    name: skill.name,
    version: skill.version,
    hash: hashSkillDir(skill.dir),
    scene,
    scope: skill.scope,
    sourceConfig: skill.sourceConfig,
  }));
}

// 项目配置只在存在 .skills.toml 时参与解析；没有时项目订阅为空。
// withSource=false 时不记录来源配置（命令行 list / why 的现有行为，why 因此显示“(未知)”）。
export function computeContext(
  ctx: AgentContext,
  cfg: SkillsConfig,
  // pin：按这个项目固定计算（use --scope project --dry-run 时尚未写入）；null 表示按未固定计算；缺省读 .skills.toml
  opts: { withSource?: boolean; pin?: string | null } = {},
): ResolveContextResult {
  const root = ctx.projectRoot;
  const diskCfg = root && hasProjectConfig(root) ? loadProjectConfig(root) : undefined;
  const projectCfg =
    opts.pin === undefined || !root ? diskCfg : { ...(diskCfg ?? { inherit_global: true, scenes: {} }), scene: opts.pin ?? undefined };
  const withSource = opts.withSource ?? true;
  const sourceConfig = withSource ? { global: ctx.paths.configFile, project: root ? projectConfigPath(root) : undefined } : undefined;
  if (isSceneModelConfig(ctx)) {
    // scene-model（design D4）：空订阅表示什么都没有；项目固定场景时，项目视图 = 固定场景的技能 + 以固定场景为键的追加
    const pinned = projectCfg?.scene;
    return resolveSceneContext({
      globalSkills: activeGlobalEnabled(cfg),
      project: root && projectCfg
        ? pinned
          ? { pinnedSkills: cfg.scenes[pinned]?.global ?? [], additions: activeProjectEnabled(projectCfg, pinned) }
          : { additions: activeProjectEnabled(projectCfg, cfg.active_scene) }
        : undefined,
      mode: cfg.mode,
      registry: registrySkills(ctx, cfg),
      sourceConfig,
    });
  }
  return resolveContext(
    activeGlobalEnabled(cfg),
    root && projectCfg ? activeProjectEnabled(projectCfg, cfg.active_scene) : [],
    cfg.mode,
    registrySkills(ctx, cfg),
    withSource
      ? { global: ctx.paths.configFile, project: root ? projectConfigPath(root) : undefined }
      : undefined,
  );
}

// 同一个 Agent、换一个项目根的上下文（入口按调用传入项目根时使用）。
export function atRoot(ctx: AgentContext, projectRoot: string | undefined): AgentContext {
  return projectRoot === ctx.projectRoot ? ctx : { ...ctx, projectRoot };
}

// 解析上下文与锁条目的共享辅助函数（原先在 index.ts 与 electron/api.ts 各有一份）。
// 本模块只依赖 config、resolver、crypto，不依赖任何入口，避免循环依赖。
import { existsSync } from 'node:fs';
import { activeGlobalEnabled, activeProjectEnabled, loadProjectConfig, projectConfigPath } from '../config.js';
import type { SkillsConfig } from '../config.js';
import { hashSkillDir } from '../crypto.js';
// 迁移期：C3 改为接收 AgentContext 后不再引用兼容层
import { CONFIG_PATH, resolveContext } from '../legacy/compat.js';
import type { ResolvedSkill } from '../types.js';

export function hasProjectConfig(root?: string): root is string {
  return Boolean(root && existsSync(projectConfigPath(root)));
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
export function computeContext(cfg: SkillsConfig, root?: string) {
  const projectCfg = root && hasProjectConfig(root) ? loadProjectConfig(root) : undefined;
  return resolveContext(
    activeGlobalEnabled(cfg),
    root && projectCfg ? activeProjectEnabled(projectCfg, cfg.active_scene) : [],
    cfg.mode,
    undefined,
    { global: CONFIG_PATH, project: root ? projectConfigPath(root) : undefined },
  );
}

// 场景与订阅的增删（D3）。服务层只读写配置，不输出文字。
// 入口负责渲染与同步：CLI 与桌面端的差异（例如 setScene 不同步）由入口决定。
// 写入顺序与原实现保持一致：先改配置，再由入口输出或同步。
import { loadProjectConfig, saveProjectConfig } from '../config.js';
// 迁移期：C3 改为接收 AgentContext 后不再引用兼容层
import { loadConfig, saveConfig } from '../legacy/compat.js';
import { syncScene } from './sync.js';
import type { SyncContext, SyncResult } from './sync.js';

export interface RemoveOptions {
  // 桌面端的删除总是写回配置；CLI 只在场景存在时写回。两者保持原样（D3）。
  alwaysSave?: boolean;
}

// 只写配置：切换活动场景，场景不存在时先创建。返回新的活动场景名。
export function setActiveScene(scene: string): string {
  const cfg = loadConfig();
  if (!cfg.scenes[scene]) cfg.scenes[scene] = { global: [] };
  cfg.active_scene = scene;
  saveConfig(cfg);
  return cfg.active_scene;
}

// 切换场景并同步。afterSave 在配置写入之后、同步之前执行，供 CLI 保持“已切换”提示的位置。
export function useScene(
  scene: string,
  ctx: SyncContext,
  opts: { afterSave?: () => void } = {},
): SyncResult {
  setActiveScene(scene);
  opts.afterSave?.();
  return syncScene({ prune: false, dryRun: false }, ctx);
}

export function addGlobal(name: string, scene: string): void {
  const cfg = loadConfig();
  if (!cfg.scenes[scene]) cfg.scenes[scene] = { global: [] };
  if (!cfg.scenes[scene].global.includes(name)) cfg.scenes[scene].global.push(name);
  saveConfig(cfg);
}

export function removeGlobal(name: string, scene: string, opts: RemoveOptions = {}): void {
  const cfg = loadConfig();
  if (cfg.scenes[scene]) {
    cfg.scenes[scene].global = cfg.scenes[scene].global.filter((item) => item !== name);
  }
  if (opts.alwaysSave || cfg.scenes[scene]) saveConfig(cfg);
}

export function addProject(root: string, name: string, scene: string): void {
  const cfg = loadProjectConfig(root);
  if (!cfg.scenes[scene]) cfg.scenes[scene] = { project: [] };
  if (!cfg.scenes[scene].project.includes(name)) cfg.scenes[scene].project.push(name);
  saveProjectConfig(root, cfg);
}

export function removeProject(root: string, name: string, scene: string, opts: RemoveOptions = {}): void {
  const cfg = loadProjectConfig(root);
  if (cfg.scenes[scene]) {
    cfg.scenes[scene].project = cfg.scenes[scene].project.filter((item) => item !== name);
  }
  if (opts.alwaysSave || cfg.scenes[scene]) saveProjectConfig(root, cfg);
}

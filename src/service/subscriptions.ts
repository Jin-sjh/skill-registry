// 场景与订阅的增删（D3）。服务层只读写配置，不输出文字。
// 入口负责渲染与同步：CLI 与桌面端的差异（例如 setScene 不同步）由入口决定。
// 写入顺序与原实现保持一致：先改配置，再由入口输出或同步。
import { loadProjectConfig, saveProjectConfig } from '../config.js';
import type { AgentContext } from '../sdk/context.js';
import { readConfig, writeConfig } from './context.js';
import { syncScene } from './sync.js';
import type { SyncResult } from './sync.js';

export interface RemoveOptions {
  // 桌面端的删除总是写回配置；CLI 只在场景存在时写回。两者保持原样（D3）。
  alwaysSave?: boolean;
}

// 只写配置：切换活动场景，场景不存在时先创建。返回新的活动场景名。
export function setActiveScene(ctx: AgentContext, scene: string): string {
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
  const cfg = readConfig(ctx);
  if (!cfg.scenes[scene]) cfg.scenes[scene] = { global: [] };
  if (!cfg.scenes[scene].global.includes(name)) cfg.scenes[scene].global.push(name);
  writeConfig(ctx, cfg);
}

// 返回该技能原先是否在订阅里（不在时仍照旧保存与同步，只把结果标为 not-subscribed）
export function removeGlobal(ctx: AgentContext, name: string, scene: string, opts: RemoveOptions = {}): boolean {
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
  const cfg = readConfig(ctx);
  if (cfg.scenes[name]) return { status: 'duplicate' };
  cfg.scenes[name] = { global: [] };
  writeConfig(ctx, cfg);
  return { status: 'ok' };
}

// 与现状一致：不检查是否存在，总是写回（空名称等校验属于 scene-model 变更）。
export function removeScene(ctx: AgentContext, name: string): void {
  const cfg = readConfig(ctx);
  delete cfg.scenes[name];
  writeConfig(ctx, cfg);
}

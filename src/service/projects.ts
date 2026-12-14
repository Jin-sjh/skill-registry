// 项目登记表（scene-model design D6，任务 4.5）：只记路径，存放在共享场景文件的 [[projects]]。
// 路径不存在的条目在列表中标出，不自动删除。没有共享场景文件时（C3–C5）写入返回 migration-required。
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadProjectConfig } from '../config.js';
import type { AgentContext } from '../sdk/context.js';
import { mutateSceneModel } from '../scenes/model-write.js';
import { emptyWorkbench, readWorkbench, workbenchPath } from '../scenes/workbench.js';
import { hasProjectConfig } from './context.js';

export interface ProjectEntry {
  path: string;
  exists: boolean;
  pinned?: string; // .skills.toml 固定的场景
}

export type ProjectListResult = { status: 'ok'; projects: ProjectEntry[] };

export type ProjectEditResult =
  | { status: 'ok'; path: string }
  | { status: 'migration-required' }
  | { status: 'path-missing'; path: string }
  | { status: 'already-registered'; path: string }
  | { status: 'not-registered'; path: string };

const env = (ctx: AgentContext) => ({ home: ctx.home, env: ctx.env, platform: ctx.platform });

function pinnedOf(path: string): string | undefined {
  try {
    return hasProjectConfig(path) ? loadProjectConfig(path).scene : undefined;
  } catch {
    return undefined; // 无法解析的 .skills.toml：列表里不显示固定
  }
}

export function listProjects(ctx: AgentContext): ProjectListResult {
  const wb = readWorkbench(workbenchPath(ctx.home)) ?? emptyWorkbench();
  return {
    status: 'ok',
    projects: wb.projects.map((p) => {
      const exists = existsSync(p.path);
      const pinned = exists ? pinnedOf(p.path) : undefined;
      return { path: p.path, exists, ...(pinned ? { pinned } : {}) };
    }),
  };
}

export function registerProject(ctx: AgentContext, path: string): ProjectEditResult {
  const abs = resolve(path);
  if (!existsSync(workbenchPath(ctx.home))) return { status: 'migration-required' };
  if (!existsSync(abs)) return { status: 'path-missing', path: abs };
  return mutateSceneModel(env(ctx), (m) => {
    if (m.workbench.projects.some((p) => p.path === abs)) return { status: 'already-registered', path: abs };
    m.workbench.projects.push({ path: abs });
    return { status: 'ok', path: abs };
  });
}

export function unregisterProject(ctx: AgentContext, path: string): ProjectEditResult {
  const abs = resolve(path);
  if (!existsSync(workbenchPath(ctx.home))) return { status: 'migration-required' };
  return mutateSceneModel(env(ctx), (m) => {
    const before = m.workbench.projects.length;
    m.workbench.projects = m.workbench.projects.filter((p) => p.path !== abs);
    return m.workbench.projects.length === before ? { status: 'not-registered', path: abs } : { status: 'ok', path: abs };
  });
}

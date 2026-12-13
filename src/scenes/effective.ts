// 新模型的生效计算（scene-model design D1、D4，任务 2.8）。纯函数，不读写文件。
//
// - 场景的生效内容 = 共享定义套用该 Agent 的覆盖；覆盖按面（技能、MCP、模型）整体替换，不合并。
// - 空订阅不选中任何技能（旧结构 lenient 下的“空即全部”只留在 schema 1 的路径，迁移时展开为显式列表）。
// - 项目视图：未固定时只有以 Agent 当前场景为键的项目追加（与改动前相同）；
//   固定时为固定场景的技能加上以固定场景为键的项目追加，同名时项目追加优先。
import { resolveSubscriptions } from '../resolver.js';
import type { ResolveContextResult } from '../resolver.js';
import type { Mode, ResolvedSkill, SkillMeta } from '../types.js';
import { parseDep } from '../version.js';
import type { SceneDef, SceneModel } from './workbench.js';

export interface SceneOverrideLike {
  skills?: string[];
  mcp?: string[];
  model?: SceneModel;
}

export interface EffectiveScene {
  skills: string[];
  mcp: string[];
  model?: SceneModel;
}

// 场景不存在时返回 undefined（调用方按悬空场景处理）。
export function effectiveScene(
  scenes: Record<string, SceneDef>,
  overrides: Record<string, SceneOverrideLike>,
  name: string,
): EffectiveScene | undefined {
  const def = scenes[name];
  if (!def) return undefined;
  const o = overrides[name] ?? {};
  const out: EffectiveScene = { skills: [...(o.skills ?? def.skills)], mcp: [...(o.mcp ?? def.mcp)] };
  const model = o.model ?? def.model;
  if (model) out.model = { ...model };
  return out;
}

// 项目视图的订阅：固定时场景技能在前、项目追加按名替换同名项。
export function projectSeeds(opts: { pinnedSkills?: string[]; additions: string[] }): string[] {
  if (!opts.pinnedSkills) return [...opts.additions];
  const added = new Set(opts.additions.map((s) => parseDep(s).name));
  return [...opts.pinnedSkills.filter((s) => !added.has(parseDep(s).name)), ...opts.additions];
}

export interface ResolveSceneContextInput {
  globalSkills: string[]; // Agent 当前场景的生效技能
  project?: { pinnedSkills?: string[]; additions: string[] };
  mode: Mode;
  registry: SkillMeta[];
  sourceConfig?: { global?: string; project?: string };
}

// 新模型的全局与项目解析：两侧都不把空订阅当作全部；依赖递归与严格/宽松语义沿用 resolveSubscriptions。
export function resolveSceneContext(input: ResolveSceneContextInput): ResolveContextResult {
  const g = resolveSubscriptions(input.globalSkills, input.mode, input.registry, {
    scope: 'global',
    sourceConfig: input.sourceConfig?.global,
    emptyMeansAll: false,
  });
  const seeds = input.project ? projectSeeds(input.project) : [];
  const p = resolveSubscriptions(seeds, input.mode, input.registry, {
    scope: 'project',
    sourceConfig: input.sourceConfig?.project,
    emptyMeansAll: false,
  });
  const byName = new Map<string, ResolvedSkill>();
  for (const s of [...g.skills, ...p.skills]) {
    const prev = byName.get(s.name);
    if (!prev || s.scope === 'project') byName.set(s.name, s);
  }
  return {
    globalSkills: g.skills,
    projectSkills: p.skills,
    effectiveSkills: [...byName.values()],
    warnings: [...g.warnings, ...p.warnings],
    errors: [...g.errors, ...p.errors],
  };
}

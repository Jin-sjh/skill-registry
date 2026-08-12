import { listSkills } from './registry.js';
import { cmpVer, parseDep, satisfies } from './version.js';
import type { Mode, ResolvedSkill, Scope, SkillMeta } from './types.js';

export interface ResolveResult {
  skills: ResolvedSkill[];
  warnings: string[];
  errors: string[];
}

export interface ResolveContextResult {
  globalSkills: ResolvedSkill[];
  projectSkills: ResolvedSkill[];
  effectiveSkills: ResolvedSkill[];
  warnings: string[];
  errors: string[];
}

export interface ResolveOptions {
  scope?: Scope;
  sourceConfig?: string;
  emptyMeansAll?: boolean;
}

export function resolveSubscriptions(
  enabled: string[],
  mode: Mode,
  skills?: SkillMeta[],
  options: ResolveOptions = {},
): ResolveResult {
  const warnings: string[] = [];
  const errors: string[] = [];
  const all = skills ?? listSkills();
  const scope = options.scope ?? 'global';
  const sourceConfig = options.sourceConfig;
  const byName = new Map<string, SkillMeta[]>();
  for (const skill of all) {
    if (!byName.has(skill.name)) byName.set(skill.name, []);
    byName.get(skill.name)!.push(skill);
  }

  const seeds = enabled.length || options.emptyMeansAll
    ? (enabled.length ? enabled : all.map((s) => s.name))
    : [];
  const resolved = new Map<string, ResolvedSkill>();
  const visiting = new Set<string>();

  function pickBest(name: string, range: string): SkillMeta | undefined {
    const candidates = (byName.get(name) ?? []).filter((candidate) =>
      satisfies(candidate.version, range),
    );
    if (candidates.length === 0) return undefined;
    return candidates.sort((a, b) => cmpVer(b.version, a.version))[0];
  }

  function visit(name: string, meta: SkillMeta): void {
    if (resolved.has(name)) return;
    if (visiting.has(name)) {
      errors.push(`依赖环检测到: ${name}`);
      return;
    }
    visiting.add(name);
    for (const dep of meta.dependsOn) {
      const { name: dependencyName, range } = parseDep(dep);
      const dependency = pickBest(dependencyName, range);
      if (!dependency) {
        if (mode === 'strict') {
          errors.push(`缺少依赖 ${dep}（技能 ${name} 需要）`);
        } else {
          warnings.push(`跳过缺失依赖 ${dep}`);
        }
        continue;
      }
      visit(dependencyName, dependency);
    }
    visiting.delete(name);
    resolved.set(name, {
      name: meta.name,
      version: meta.version,
      dir: meta.dir,
      dependsOn: meta.dependsOn,
      scope,
      sourceConfig,
    });
  }

  for (const seed of seeds) {
    const { name, range } = parseDep(seed);
    const meta = pickBest(name, range);
    if (!meta) {
      if (mode === 'strict') errors.push(`未找到技能 ${seed}`);
      else warnings.push(`跳过缺失技能 ${seed}`);
      continue;
    }
    visit(name, meta);
  }

  return { skills: [...resolved.values()], warnings, errors };
}

// 旧接口：保持全局场景解析语义，空订阅在 lenient 下表示全量。
export function resolveScene(
  enabled: string[],
  mode: Mode,
  skills?: SkillMeta[],
): ResolveResult {
  return resolveSubscriptions(enabled, mode, skills, {
    scope: 'global',
    emptyMeansAll: mode === 'lenient',
  });
}

export function resolveContext(
  globalEnabled: string[],
  projectEnabled: string[],
  mode: Mode,
  skills?: SkillMeta[],
  sourceConfig?: { global?: string; project?: string },
): ResolveContextResult {
  const globalResult = resolveSubscriptions(globalEnabled, mode, skills, {
    scope: 'global',
    sourceConfig: sourceConfig?.global,
    emptyMeansAll: mode === 'lenient',
  });
  const projectResult = resolveSubscriptions(projectEnabled, mode, skills, {
    scope: 'project',
    sourceConfig: sourceConfig?.project,
    emptyMeansAll: false,
  });
  const effectiveByName = new Map<string, ResolvedSkill>();
  for (const skill of [...globalResult.skills, ...projectResult.skills]) {
    const previous = effectiveByName.get(skill.name);
    if (!previous || skill.scope === 'project') effectiveByName.set(skill.name, skill);
  }
  return {
    globalSkills: globalResult.skills,
    projectSkills: projectResult.skills,
    effectiveSkills: [...effectiveByName.values()],
    warnings: [...globalResult.warnings, ...projectResult.warnings],
    errors: [...globalResult.errors, ...projectResult.errors],
  };
}

// scene-model 任务 2.8：新模型的生效计算。
import { describe, expect, it } from 'vitest';
import { resolveContext } from '../src/resolver.js';
import { effectiveScene, projectSeeds, resolveSceneContext } from '../src/scenes/effective.js';
import type { SceneDef } from '../src/scenes/workbench.js';
import type { SkillMeta } from '../src/types.js';

const meta = (name: string, version = '1.0.0', dependsOn: string[] = []): SkillMeta =>
  ({ name, version, dir: `/r/${name}/${version}`, dependsOn }) as SkillMeta;
const registry = [meta('a'), meta('b', '1.0.0', ['c']), meta('c'), meta('d', '1.0.0'), meta('d', '2.0.0'), meta('p'), meta('r')];
const names = (xs: { name: string }[]): string[] => xs.map((x) => x.name).sort();

const scenes: Record<string, SceneDef> = {
  work: { skills: ['a', 'b'], mcp: ['search'], model: { tier: 'balanced' }, extra: {} },
  bare: { skills: [], mcp: [], extra: {} },
};

describe('effectiveScene：共享定义套用覆盖', () => {
  it('没有覆盖：取共享定义', () => {
    expect(effectiveScene(scenes, {}, 'work')).toEqual({ skills: ['a', 'b'], mcp: ['search'], model: { tier: 'balanced' } });
  });

  it('覆盖按面整体替换，不合并；未覆盖的面沿用共享定义', () => {
    expect(effectiveScene(scenes, { work: { skills: ['d'] } }, 'work')).toEqual({ skills: ['d'], mcp: ['search'], model: { tier: 'balanced' } });
    expect(effectiveScene(scenes, { work: { mcp: [], model: { name: 'x' } } }, 'work')).toEqual({ skills: ['a', 'b'], mcp: [], model: { name: 'x' } });
  });

  it('没有模型的场景：结果不含 model', () => {
    expect(effectiveScene(scenes, {}, 'bare')).toEqual({ skills: [], mcp: [] });
  });

  it('场景不存在返回 undefined；返回值与输入不共享数组', () => {
    expect(effectiveScene(scenes, {}, 'nope')).toBeUndefined();
    effectiveScene(scenes, {}, 'work')!.skills.push('zzz');
    expect(scenes.work.skills).toEqual(['a', 'b']);
  });
});

describe('resolveSceneContext：新模型解析', () => {
  it('空订阅不选中任何技能（lenient 也一样）；旧路径仍是全部', () => {
    expect(resolveSceneContext({ globalSkills: [], mode: 'lenient', registry }).effectiveSkills).toEqual([]);
    expect(resolveContext([], [], 'lenient', registry).effectiveSkills.length).toBe(6);
  });

  it('依赖递归', () => {
    expect(names(resolveSceneContext({ globalSkills: ['b'], mode: 'lenient', registry }).effectiveSkills)).toEqual(['b', 'c']);
  });

  it('未固定的项目：项目视图只有追加', () => {
    const r = resolveSceneContext({ globalSkills: ['a'], project: { additions: ['p'] }, mode: 'lenient', registry });
    expect(names(r.projectSkills)).toEqual(['p']);
    expect(names(r.effectiveSkills)).toEqual(['a', 'p']);
  });

  it('固定的项目：固定场景的技能加追加，与全局场景无关', () => {
    const r = resolveSceneContext({ globalSkills: ['a'], project: { pinnedSkills: ['r'], additions: ['p'] }, mode: 'lenient', registry });
    expect(names(r.projectSkills)).toEqual(['p', 'r']);
  });

  it('同名时项目追加优先（追加的版本范围生效）', () => {
    expect(projectSeeds({ pinnedSkills: ['d', 'r'], additions: ['d@^1'] })).toEqual(['r', 'd@^1']);
    const r = resolveSceneContext({ globalSkills: ['d'], project: { pinnedSkills: ['d'], additions: ['d@^1'] }, mode: 'lenient', registry });
    expect(r.globalSkills.find((s) => s.name === 'd')!.version).toBe('2.0.0');
    const eff = r.effectiveSkills.find((s) => s.name === 'd')!;
    expect(eff).toMatchObject({ version: '1.0.0', scope: 'project' });
  });

  it('strict：缺失技能报错；lenient：警告', () => {
    expect(resolveSceneContext({ globalSkills: ['zz'], mode: 'strict', registry }).errors).toHaveLength(1);
    expect(resolveSceneContext({ globalSkills: ['zz'], mode: 'lenient', registry }).warnings).toHaveLength(1);
  });
});

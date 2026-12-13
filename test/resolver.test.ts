import { describe, expect, it } from 'vitest';
import { resolveContext, resolveScene } from '../src/resolver.js';
import type { SkillMeta } from '../src/types.js';

const mk = (name: string, version: string, dependsOn: string[] = []): SkillMeta => ({
  name,
  version,
  dir: `/tmp/reg/${name}/${version}`,
  dependsOn,
  frontmatter: {},
});

const skills: SkillMeta[] = [
  mk('a', '1.0.0', ['b@1']),
  mk('b', '1.0.0'),
  mk('c', '2.0.0'),
  mk('c', '1.0.0'),
  mk('cyc', '1.0.0', ['cyc']),
];

describe('resolver', () => {
  it('按语义版本取最高：1.10.0 高于 1.9.0（与 getSkill 相同，I-009）', () => {
    const r = resolveScene(['v'], 'lenient', [mk('v', '1.9.0'), mk('v', '1.10.0')]);
    expect(r.skills[0].version).toBe('1.10.0');
  });

  it('lenient 展开 depends_on 闭包', () => {
    const r = resolveScene(['a'], 'lenient', skills);
    expect(r.errors).toHaveLength(0);
    expect(r.skills.map((s) => s.name).sort()).toEqual(['a', 'b']);
  });

  it('^range 选最高满足版本', () => {
    const r = resolveScene(['c@^1'], 'lenient', skills);
    expect(r.skills[0].version).toBe('1.0.0');
  });

  it('strict 缺失依赖报错', () => {
    const r = resolveScene(['missing'], 'strict', skills);
    expect(r.errors.length).toBeGreaterThan(0);
  });

  it('lenient 缺失依赖警告跳过', () => {
    const r = resolveScene(['missing'], 'lenient', skills);
    expect(r.errors).toHaveLength(0);
    expect(r.warnings.length).toBeGreaterThan(0);
  });

  it('检测依赖环', () => {
    const r = resolveScene(['cyc'], 'lenient', skills);
    expect(r.errors.some((e) => e.includes('依赖环'))).toBe(true);
  });

  it('lenient 空订阅物化全部（按 name 去重）', () => {
    const r = resolveScene([], 'lenient', skills);
    expect(r.skills.map((s) => s.name).sort()).toEqual(['a', 'b', 'c', 'cyc']);
  });

  it('同一个 active_scene 分别解析全局和项目技能', () => {
    const r = resolveContext(['a'], ['c'], 'strict', skills, {
      global: '/tmp/config.toml',
      project: '/tmp/project/.skills.toml',
    });
    expect(r.errors).toHaveLength(0);
    expect(r.globalSkills.map((s) => s.name)).toEqual(['b', 'a']);
    expect(r.projectSkills.map((s) => s.name)).toEqual(['c']);
    expect(r.projectSkills[0].scope).toBe('project');
    expect(r.effectiveSkills.map((s) => s.name).sort()).toEqual(['a', 'b', 'c']);
  });

  it('项目空订阅不会误展开全量', () => {
    const r = resolveContext([], [], 'lenient', skills);
    expect(r.globalSkills.map((s) => s.name).sort()).toEqual(['a', 'b', 'c', 'cyc']);
    expect(r.projectSkills).toHaveLength(0);
  });
});

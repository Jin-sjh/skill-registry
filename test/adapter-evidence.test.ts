// 适配描述的证据校验（agent-adapter-sdk 任务 2.1 / 2.2）：
// 每个已声明的面都有证据与来源；secondary / unverified / absent 的取值不驱动默认行为。
import { describe, expect, it } from 'vitest';
import { BUILTIN_ADAPTERS, BUILTIN_ORDER } from '../src/adapters/builtin/index.js';
import { drivesDefault, evidenceLabel, surfacesOf } from '../src/adapters/evidence.js';
import { toLegacyProfile } from '../src/adapters/load.js';

describe('内置适配描述', () => {
  it('内置顺序固定', () => {
    expect(BUILTIN_ORDER).toEqual(['workbuddy', 'codebuddy', 'claude-code', 'codex', 'gemini', 'copilot', 'trae']);
  });

  it.each(BUILTIN_ADAPTERS.map((a) => [a.name, a] as const))('%s：每个已声明的面都有证据与来源', (_n, a) => {
    for (const surface of surfacesOf(a)) {
      const ev = a.evidence[surface];
      expect(ev, `${a.name}.${surface} 缺少证据`).toBeDefined();
      expect(ev!.source.trim().length, `${a.name}.${surface} 缺少来源`).toBeGreaterThan(0);
    }
  });

  it('workbuddy / gemini / copilot / trae 全部标为未验证', () => {
    for (const n of ['workbuddy', 'gemini', 'copilot', 'trae']) {
      const a = BUILTIN_ADAPTERS.find((x) => x.name === n)!;
      for (const ev of Object.values(a.evidence)) expect(ev!.level).toBe('unverified');
    }
  });

  it('codebuddy 的新增声明为二手来源（待复核），不得标为官方文档', () => {
    const a = BUILTIN_ADAPTERS.find((x) => x.name === 'codebuddy')!;
    for (const s of ['skills', 'mcp', 'model', 'instructions', 'env', 'homeEnv'] as const) {
      expect(a.evidence[s]!.level, s).toBe('secondary');
      expect(evidenceLabel(a.evidence[s]!)).toBe('待复核');
    }
  });

  it('codex：auto 顺序不含 junction，~/.agents/skills 只作为 alternatives', () => {
    const a = BUILTIN_ADAPTERS.find((x) => x.name === 'codex')!;
    expect(a.skills.link.auto.win32).toEqual(['symlink', 'copy']);
    expect(a.skills.user).toBe('~/.codex/skills');
    expect(a.skills.alternatives).toEqual(['~/.agents/skills']);
    expect(a.mcp?.writer).toBe('toml'); // scene-model 任务 5.4：由 TOML 区段编辑器写入（原为 none）
    expect(a.env && a.evidence.env?.level).toBeFalsy(); // codex 没有 env 声明
    expect(a.evidence.env?.level).toBe('absent');
  });

  it('默认链接风格与改动前一致', () => {
    const style = Object.fromEntries(BUILTIN_ADAPTERS.map((a) => [a.name, a.skills.link.style]));
    expect(style).toEqual({
      workbuddy: 'dir',
      codebuddy: 'dir',
      'claude-code': 'contents',
      codex: 'contents',
      gemini: 'contents',
      copilot: 'contents',
      trae: 'contents',
    });
  });

  it('证据等级与“可驱动默认行为”的对应', () => {
    expect(drivesDefault('verified')).toBe(true);
    expect(drivesDefault('documented')).toBe(true);
    expect(drivesDefault('source')).toBe(true);
    expect(drivesDefault('secondary')).toBe(false);
    expect(drivesDefault('unverified')).toBe(false);
    expect(drivesDefault('absent')).toBe(false);
    expect(evidenceLabel({ level: 'unverified', source: 'x' })).toBe('待验证');
    expect(evidenceLabel({ level: 'absent', source: 'x' })).toBe('无此能力');
  });

  it('描述派生出的旧 profile 不含任何仅来自 secondary / unverified 声明的新字段', () => {
    const keys = Object.keys(toLegacyProfile(BUILTIN_ADAPTERS[0], '/h')).sort();
    expect(keys).toEqual(
      ['aliases', 'configDir', 'linkStyle', 'mcpConfigPaths', 'modelConfig', 'name', 'projectViewName', 'registryDir', 'skillMarker', 'viewDir', 'viewFormat'].sort(),
    );
  });
});

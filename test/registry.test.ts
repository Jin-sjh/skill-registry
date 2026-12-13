// registry / doctor 的特征测试（agent-adapter-sdk 任务 3.3）：此前没有专门测试，C2 参数化后用显式目录覆盖。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultConfig } from '../src/config.js';
import { doctor } from '../src/doctor.js';
import { ensureRegistry, getSkill, listSkills, migrateLegacyRegistries, planMigrate, runMigrate } from '../src/registry.js';
import type { AgentProfile } from '../src/adapters/schema.js';
import { normalizer } from './_norm.js';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'registry-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function skill(dir: string, name: string, version: string, body = '', deps: string[] = []): void {
  const d = join(dir, name, version);
  mkdirSync(d, { recursive: true });
  const depLine = deps.length ? `depends_on: [${deps.join(', ')}]\n` : '';
  writeFileSync(join(d, 'SKILL.md'), `---\nname: ${name}\nversion: ${version}\n${depLine}---\n${body}\n`);
}

const profile = (name: string, registryDir: string): AgentProfile => ({
  name,
  registryDir,
  viewDir: join(root, name, 'skills'),
  configDir: join(root, 'cfg', name),
  projectViewName: `.${name}`,
  skillMarker: 'SKILL.md',
  viewFormat: 'native',
  linkStyle: 'dir',
  aliases: [],
});

describe('registry（显式目录）', () => {
  // scene-model 任务 2.3：I-009 复现。字符串比较会把 1.9.0 排在 1.10.0 之前。
  it('getSkill 按语义版本取最高：1.10.0 高于 1.9.0', () => {
    const reg = join(root, 'reg');
    skill(reg, 'v', '1.9.0');
    skill(reg, 'v', '1.10.0');
    skill(reg, 'v', '1.2.0');
    expect(getSkill(reg, 'v')?.version).toBe('1.10.0');
    expect(getSkill(reg, 'v', '^1')?.version).toBe('1.10.0');
    expect(getSkill(reg, 'v', '~1.9.0')?.version).toBe('1.9.0');
  });

  it('ensureRegistry 建目录；listSkills 只列含 SKILL.md 的版本；getSkill 选满足范围的最高版本', () => {
    const reg = join(root, 'reg');
    expect(listSkills(reg)).toEqual([]);
    ensureRegistry(reg);
    expect(existsSync(reg)).toBe(true);
    skill(reg, 'a', '1.0.0');
    skill(reg, 'a', '1.2.0');
    skill(reg, 'b', '0.1.0');
    mkdirSync(join(reg, 'b', 'broken'), { recursive: true }); // 无 SKILL.md
    expect(listSkills(reg).map((s) => `${s.name}@${s.version}`).sort()).toEqual(['a@1.0.0', 'a@1.2.0', 'b@0.1.0']);
    expect(getSkill(reg, 'a')?.version).toBe('1.2.0');
    expect(getSkill(reg, 'a', '~1.0.0')?.version).toBe('1.0.0');
    expect(getSkill(reg, 'zzz')).toBeUndefined();
  });

  it('listSkills 跳过点开头的技能目录与版本目录（registry-foundation 2.2）', () => {
    const reg = join(root, 'reg');
    skill(reg, 'demo', '1.0.0');
    skill(join(reg, '.backups', 'uninstall'), 'x', '1.0.0'); // 三层深，本来就不会被列出
    skill(reg, '.backups', 'x'); // .backups/x/SKILL.md
    skill(reg, '.tmp-install-1-1', 'demo'); // .tmp-install-1-1/demo/SKILL.md：旧实现会把它当作技能
    skill(reg, 'demo', '.hidden'); // demo/.hidden/SKILL.md
    writeFileSync(join(reg, '.skills-sources.toml'), 'schema = "1"\n');
    expect(listSkills(reg).map((s) => `${s.name}@${s.version}`)).toEqual(['demo@1.0.0']);
    expect(getSkill(reg, 'demo')?.version).toBe('1.0.0');
  });

  it('planMigrate / runMigrate：目标已存在则跳过，dry-run 不复制', () => {
    const reg = join(root, 'reg');
    const src = join(root, 'view');
    for (const n of ['x', 'y']) {
      mkdirSync(join(src, n), { recursive: true });
      writeFileSync(join(src, n, 'SKILL.md'), `---\nname: ${n}\nversion: 2.0.0\n---\n`);
    }
    skill(reg, 'y', '2.0.0');
    const plans = planMigrate(src, reg);
    expect(plans.map((p) => [p.name, p.exists])).toEqual([
      ['x', false],
      ['y', true],
    ]);
    expect(runMigrate(plans, true, reg).map(normalizer({ '<T>': root }))).toEqual([
      '[dry-run] would copy <T>/view/x -> <T>/reg/x/2.0.0',
      'skip (exists) y@2.0.0',
    ]);
    expect(existsSync(join(reg, 'x'))).toBe(false);
    expect(runMigrate(plans, false, reg)).toEqual(['copied x@2.0.0', 'skip (exists) y@2.0.0']);
    expect(existsSync(join(reg, 'x', '2.0.0', 'SKILL.md'))).toBe(true);
  });

  it('migrateLegacyRegistries：只把各 Agent 专属 registry 中共享目录没有的版本并入；非共享模式什么都不做', () => {
    const shared = join(root, 'shared');
    const legacyA = join(root, 'legacyA');
    // 旧的专属 registry 是扁平结构：<registry>/<name>/SKILL.md（版本取自 frontmatter）
    for (const n of ['p', 'q']) {
      mkdirSync(join(legacyA, n), { recursive: true });
      writeFileSync(join(legacyA, n, 'SKILL.md'), `---
name: ${n}
version: 1.0.0
---
`);
    }
    skill(shared, 'q', '1.0.0');
    const profiles = [profile('a', legacyA), profile('s', shared), profile('missing', join(root, 'nope'))];
    const cfg = defaultConfig();
    expect(migrateLegacyRegistries(true, cfg, shared, profiles).length).toBe(1);
    expect(existsSync(join(shared, 'p'))).toBe(false);
    const log = migrateLegacyRegistries(false, cfg, shared, profiles);
    expect(log).toHaveLength(1);
    expect(log[0]).toContain('并入 p@1.0.0');
    expect(readdirSync(shared).sort()).toEqual(['p', 'q']);
    expect(migrateLegacyRegistries(false, { ...cfg, share_registry: false }, shared, profiles)).toEqual([]);
  });
});

describe('doctor（显式目录）', () => {
  it('找出正文提到但未声明依赖的技能', () => {
    const reg = join(root, 'reg');
    skill(reg, 'alpha', '1.0.0', '用到 beta 与 gamma', ['gamma']);
    skill(reg, 'beta', '1.0.0');
    skill(reg, 'gamma', '1.0.0');
    expect(doctor(reg)).toEqual([{ skill: 'alpha', version: '1.0.0', suggested: ['beta'] }]);
  });
});

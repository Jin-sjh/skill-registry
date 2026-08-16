import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { join } from 'node:path';
import { parseFrontmatter } from './yaml.js';
import { loadConfig, REGISTRY_DIR, resolveRegistryDir } from './config.js';
import { allProfiles } from './profiles.js';
import { satisfies } from './version.js';
import type { SkillMeta } from './types.js';

export function ensureRegistry(): void {
  mkdirSync(resolveRegistryDir(), { recursive: true });
}

// 列出注册表中所有 (name, version) 技能
export function listSkills(): SkillMeta[] {
  const reg = resolveRegistryDir();
  if (!existsSync(reg)) return [];
  const out: SkillMeta[] = [];
  for (const name of readdirSync(reg)) {
    const nameDir = join(reg, name);
    if (!statSync(nameDir).isDirectory()) continue;
    for (const ver of readdirSync(nameDir)) {
      const verDir = join(nameDir, ver);
      const skillMd = join(verDir, 'SKILL.md');
      if (!existsSync(skillMd)) continue;
      const fm = parseFrontmatter(readFileSync(skillMd, 'utf8'));
      out.push({
        name,
        version: String(fm.version ?? ver ?? '0.0.0'),
        dir: verDir,
        dependsOn: Array.isArray(fm.depends_on) ? fm.depends_on.map(String) : [],
        frontmatter: fm,
      });
    }
  }
  return out;
}

// 按 name + range 选满足的最高版本
export function getSkill(
  name: string,
  range = '*',
): SkillMeta | undefined {
  const all = listSkills().filter((s) => s.name === name);
  if (all.length === 0) return undefined;
  const sat = all.filter((s) => satisfies(s.version, range));
  if (sat.length === 0) return undefined;
  return sat.sort((a, b) => (a.version < b.version ? 1 : -1))[0];
}

// ---- 迁移：把现有 ~/.<agent>/skills/* 规划/复制进 registry ----
export interface MigratePlan {
  name: string;
  version: string;
  from: string;
  to: string;
  exists: boolean; // 目标是否已存在（幂等跳过）
}

export function planMigrate(srcDir: string): MigratePlan[] {
  if (!existsSync(srcDir)) return [];
  const plans: MigratePlan[] = [];
  for (const name of readdirSync(srcDir)) {
    const nd = join(srcDir, name);
    if (!statSync(nd).isDirectory()) continue;
    const skillMd = join(nd, 'SKILL.md');
    if (!existsSync(skillMd)) continue;
    const fm = parseFrontmatter(readFileSync(skillMd, 'utf8'));
    const ver = String(fm.version ?? '0.0.0');
    const to = join(resolveRegistryDir(), name, ver);
    plans.push({
      name,
      version: ver,
      from: nd,
      to,
      exists: existsSync(to),
    });
  }
  return plans;
}

export function runMigrate(plans: MigratePlan[], dryRun: boolean): string[] {
  const log: string[] = [];
  for (const p of plans) {
    if (p.exists) {
      log.push(`skip (exists) ${p.name}@${p.version}`);
      continue;
    }
    if (dryRun) {
      log.push(`[dry-run] would copy ${p.from} -> ${p.to}`);
      continue;
    }
    mkdirSync(join(resolveRegistryDir(), p.name), { recursive: true });
    cpSync(p.from, p.to, { recursive: true });
    log.push(`copied ${p.name}@${p.version}`);
  }
  return log;
}

// ---- 存量 registry 并表：共享模式（默认）下，把各 agent 专属 registry
// （如 ~/.workbuddy/skills-registry）的内容并入共享 registry。幂等：已存在
// 的技能不覆盖。用于 init --apply 阶段的一次性迁移。----
export function migrateLegacyRegistries(dryRun: boolean): string[] {
  const log: string[] = [];
  const cfg = loadConfig();
  if (cfg.share_registry === false) return log; // 非共享模式无需并表
  const shared = resolveRegistryDir(cfg);
  for (const profile of allProfiles()) {
    const legacy = profile.registryDir;
    if (legacy === shared) continue; // 跳过共享目录自身
    if (!existsSync(legacy)) continue;
    for (const name of readdirSync(legacy)) {
      const nd = join(legacy, name);
      if (!statSync(nd).isDirectory()) continue;
      const skillMd = join(nd, 'SKILL.md');
      if (!existsSync(skillMd)) continue;
      const fm = parseFrontmatter(readFileSync(skillMd, 'utf8'));
      const ver = String(fm.version ?? '0.0.0');
      const target = join(shared, name, ver);
      if (existsSync(target)) continue;
      if (dryRun) {
        log.push(`[dry-run] 并入 ${nd} -> ${target}`);
        continue;
      }
      mkdirSync(join(shared, name), { recursive: true });
      cpSync(nd, target, { recursive: true });
      log.push(`并入 ${name}@${ver} (来自 ${legacy})`);
    }
  }
  return log;
}

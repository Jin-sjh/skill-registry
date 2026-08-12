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
import { REGISTRY_DIR } from './config.js';
import { satisfies } from './version.js';
import type { SkillMeta } from './types.js';

export function ensureRegistry(): void {
  mkdirSync(REGISTRY_DIR, { recursive: true });
}

// 列出注册表中所有 (name, version) 技能
export function listSkills(): SkillMeta[] {
  if (!existsSync(REGISTRY_DIR)) return [];
  const out: SkillMeta[] = [];
  for (const name of readdirSync(REGISTRY_DIR)) {
    const nameDir = join(REGISTRY_DIR, name);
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

// ---- 迁移：把现有 ~/.workbuddy/skills/* 规划/复制进 registry ----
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
    const to = join(REGISTRY_DIR, name, ver);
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
    mkdirSync(join(REGISTRY_DIR, p.name), { recursive: true });
    cpSync(p.from, p.to, { recursive: true });
    log.push(`copied ${p.name}@${p.version}`);
  }
  return log;
}

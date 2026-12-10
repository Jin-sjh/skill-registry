import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { listSkills } from './registry.js';

export interface DoctorFinding {
  skill: string;
  version: string;
  suggested: string[]; // 正文里出现但未声明的技能
}

// 静态扫描：对每个技能正文，找出"出现但未在 depends_on 声明"的其他技能名。
// 这是 best-effort（动态字符串调 Skill 会漏检），用于产出补全建议，人工 review 兜底。
export function doctor(registryDir: string): DoctorFinding[] {
  const all = listSkills(registryDir);
  const names = all.map((s) => s.name);
  const findings: DoctorFinding[] = [];
  for (const s of all) {
    const md = join(s.dir, 'SKILL.md');
    if (!existsSync(md)) continue;
    const body = readFileSync(md, 'utf8');
    const declared = new Set(s.dependsOn.map((d) => d.split('@')[0]));
    const suggested = names.filter(
      (n) => n !== s.name && !declared.has(n) && body.includes(n),
    );
    if (suggested.length) findings.push({ skill: s.name, version: s.version, suggested });
  }
  return findings;
}

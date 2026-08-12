import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// 对技能目录内容做内容哈希（SKILL.md + 子文件），用于 lock 校验。
export function hashSkillDir(dir: string): string {
  const h = createHash('sha256');
  const walk = (p: string) => {
    for (const e of readdirSync(p)) {
      const fp = join(p, e);
      const st = statSync(fp);
      if (st.isDirectory()) walk(fp);
      else h.update(readFileSync(fp));
    }
  };
  walk(dir);
  return 'sha256:' + h.digest('hex').slice(0, 16);
}

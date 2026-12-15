import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// 进程内缓存：键是目录，签名是每个文件的相对路径、大小和修改时间。签名没变就复用哈希，不再读文件内容。
// 状态检查每次都会对全部技能、全部 Agent 求哈希；没有缓存时每次都要完整读一遍所有技能文件，界面明显变慢。
const hashCache = new Map<string, { sig: string; hash: string }>();

// 对技能目录内容做内容哈希（SKILL.md + 子文件），用于 lock 校验。
export function hashSkillDir(dir: string): string {
  const parts: string[] = [];
  const files: string[] = [];
  const scan = (p: string) => {
    for (const e of readdirSync(p)) {
      const fp = join(p, e);
      const st = statSync(fp);
      if (st.isDirectory()) scan(fp);
      else {
        files.push(fp);
        parts.push(`${fp.slice(dir.length)}:${st.size}:${st.mtimeMs}`);
      }
    }
  };
  scan(dir);
  const sig = parts.join('\n');
  const cached = hashCache.get(dir);
  if (cached && cached.sig === sig) return cached.hash;
  const h = createHash('sha256');
  for (const fp of files) h.update(readFileSync(fp));
  const hash = 'sha256:' + h.digest('hex').slice(0, 16);
  hashCache.set(dir, { sig, hash });
  return hash;
}

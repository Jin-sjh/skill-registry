// 稳定的树哈希（registry-foundation design D4）：只用于来源索引与 update 的比较。
// 与 crypto.ts 的 hashSkillDir 不同：按相对路径排序，并把相对路径与长度一起计入，结果与遍历顺序无关，文件改名也会改变哈希。
// .skills.lock 与 links.status() 继续用 hashSkillDir，本函数不替代它。
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface TreeListing {
  files: string[]; // 相对路径，统一为 /，按码位排序
  links: string[]; // 符号链接与 junction 的相对路径（不跟随）
}

// install 与 hashTree 共用的遍历与排除规则：跳过名为 .git 的目录；链接只记录、不进入。
export function walkTree(root: string): TreeListing {
  const files: string[] = [];
  const links: string[] = [];
  const walk = (abs: string, rel: string): void => {
    for (const name of readdirSync(abs)) {
      const childAbs = join(abs, name);
      const childRel = rel ? `${rel}/${name}` : name;
      const st = lstatSync(childAbs);
      if (st.isSymbolicLink()) links.push(childRel);
      else if (st.isDirectory()) {
        if (name !== '.git') walk(childAbs, childRel);
      } else if (st.isFile()) files.push(childRel);
    }
  };
  walk(root, '');
  const byCodePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return { files: files.sort(byCodePoint), links: links.sort(byCodePoint) };
}

export type TreeHash = { ok: true; hash: string } | { ok: false; links: string[] };

export function hashTree(root: string): TreeHash {
  const { files, links } = walkTree(root);
  if (links.length > 0) return { ok: false, links };
  const h = createHash('sha256');
  for (const rel of files) {
    const content = readFileSync(join(root, ...rel.split('/')));
    h.update(rel, 'utf8');
    h.update('\0');
    h.update(String(content.length));
    h.update('\0');
    h.update(content);
  }
  return { ok: true, hash: `tree:sha256:${h.digest('hex')}` };
}

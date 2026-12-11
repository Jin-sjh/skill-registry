// 本地来源取用（registry-foundation design D4、D5）：把本地目录复制到一个新目录，供安装事务校验与换入。
// 与 hashTree 用同一套遍历规则（walkTree）：跳过 .git 目录；来源里有符号链接或 junction 时拒绝并列出，不跟随、不复制。
import { copyFileSync, existsSync, lstatSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { walkTree } from '../hash.js';

export type LocalResult =
  | { ok: true; files: number }
  | { ok: false; code: 'not-found' | 'target' }
  | { ok: false; code: 'links'; links: string[] }; // 相对路径；来源自身是链接时为 ["."]

// destDir 必须尚不存在（由本函数创建），失败时整个删除。
export function copyLocalSource(srcDir: string, destDir: string): LocalResult {
  let st;
  try {
    st = lstatSync(srcDir);
  } catch {
    return { ok: false, code: 'not-found' };
  }
  if (st.isSymbolicLink()) return { ok: false, code: 'links', links: ['.'] };
  if (!st.isDirectory()) return { ok: false, code: 'not-found' };
  if (existsSync(destDir)) return { ok: false, code: 'target' };

  const { files, links } = walkTree(srcDir);
  if (links.length > 0) return { ok: false, code: 'links', links };
  try {
    mkdirSync(destDir, { recursive: true });
    for (const rel of files) {
      const parts = rel.split('/');
      const to = join(destDir, ...parts);
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(join(srcDir, ...parts), to);
    }
  } catch (e) {
    rmSync(destDir, { recursive: true, force: true });
    throw e;
  }
  return { ok: true, files: files.length };
}

// 链接状态查询（design D6）：链接状态语义的单一定义，list 与 doctor 后续复用。
//
// link       符号链接或 junction（Windows 上 junction 的 lstat 也报告为符号链接，不区分），
//            且 realpath 落在注册表该版本目录；contents 风格的真实目录里全部条目都是指向该版本目录的链接也算 link
// dangling   链接存在而目标不存在（contents 风格：内部有悬空的文件链接）
// copy       真实目录，与注册表版本内容哈希一致（哈希沿用 crypto.ts）
// copy-stale 真实目录，含技能标记文件，哈希不一致，且该技能记录在视图的 lock 里（由本系统写入）
// foreign    同名条目不是本系统创建的：链接指向别处、不是目录、目录里没有标记文件，
//            或内容与注册表不一致且 lock 里没有它（lock 不存在时视为没有记录）
// missing    没有条目
import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import { hashSkillDir } from '../crypto.js';
import type { ResolvedSkill } from '../types.js';

export type LinkState = 'link' | 'dangling' | 'copy' | 'copy-stale' | 'foreign' | 'missing';

export interface LinkStatusEntry {
  name: string;
  version: string;
  path: string; // 视图中的条目
  source: string; // 注册表版本目录
  state: LinkState;
  target?: string; // 链接的真实指向（可解析时）
}

function within(p: string, root: string): boolean {
  return p === root || p.startsWith(root.endsWith(sep) ? root : root + sep);
}

function realOrUndefined(p: string): string | undefined {
  try {
    return realpathSync(p);
  } catch {
    return undefined;
  }
}

function stateOf(
  entry: string,
  source: string,
  marker: string,
  ours: boolean,
): { state: LinkState; target?: string } {
  let st;
  try {
    st = lstatSync(entry);
  } catch {
    return { state: 'missing' };
  }
  const srcReal = realOrUndefined(source) ?? source;
  if (st.isSymbolicLink()) {
    const target = realOrUndefined(entry);
    if (!target) return { state: 'dangling' };
    return { state: within(target, srcReal) && target === srcReal ? 'link' : 'foreign', target };
  }
  if (!st.isDirectory()) return { state: 'foreign' };
  // contents 风格：真实目录 + 内部全为指向版本目录的链接
  const children = readdirSync(entry);
  const linked = children.filter((c) => lstatSync(join(entry, c)).isSymbolicLink());
  if (children.length > 0 && linked.length === children.length) {
    for (const c of linked) {
      const t = realOrUndefined(join(entry, c));
      if (!t) return { state: 'dangling' };
      if (!within(t, srcReal)) return { state: 'foreign' };
    }
    return { state: 'link', target: srcReal };
  }
  if (!existsSync(join(entry, marker))) return { state: 'foreign' };
  let same = false;
  try {
    same = hashSkillDir(entry) === hashSkillDir(source);
  } catch {
    same = false;
  }
  if (same) return { state: 'copy' };
  return { state: ours ? 'copy-stale' : 'foreign' };
}

// locked：视图 lock 里记录的技能名（本系统写入过的条目）；undefined 表示没有 lock
export function linkStatus(
  skills: ResolvedSkill[],
  viewDir: string,
  marker: string = 'SKILL.md',
  locked?: Set<string>,
): LinkStatusEntry[] {
  return skills.map((s) => {
    const path = join(viewDir, s.name);
    const ours = locked?.has(s.name) ?? false;
    return { name: s.name, version: s.version, path, source: s.dir, ...stateOf(path, s.dir, marker, ours) };
  });
}

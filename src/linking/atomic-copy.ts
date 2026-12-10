// 原子换入（design D6）：先在点开头的临时名下准备好新条目，再与目标交换。
// 临时名 .<name>.tmp-<pid>-<seq>、待删除名 .<name>.old-<pid>-<seq>：点开头保证不会被
// isSkillEntry 与各 Agent 的技能扫描当成技能；重建开头按精确模式清理残留。
import { basename, dirname, join } from 'node:path';
import type { FsOps } from './fs-ops.js';

let seq = 0;

export const RESIDUE = /^\.[^/\\]+\.(tmp|old)-\d+-\d+$/;

function sideName(target: string, kind: 'tmp' | 'old'): string {
  return join(dirname(target), `.${basename(target)}.${kind}-${process.pid}-${++seq}`);
}

export function tempPathFor(target: string): string {
  return sideName(target, 'tmp');
}

function errText(e: unknown): string {
  const err = e as NodeJS.ErrnoException;
  return err?.code ? `${err.code}` : String((err as Error)?.message ?? e);
}

// 把已准备好的 tmp 换入 target。失败时回滚：删 tmp、旧条目保持（或改回），返回错误说明。
export function swapIn(tmp: string, target: string, ops: FsOps): string | undefined {
  let old: string | undefined;
  if (ops.exists(target)) {
    old = sideName(target, 'old');
    try {
      ops.rename(target, old);
    } catch (e) {
      // Windows 上目录被占用（EPERM / EBUSY）：保留旧条目，不做第二次尝试
      ops.rm(tmp);
      return errText(e);
    }
  }
  try {
    ops.rename(tmp, target);
  } catch (e) {
    if (old) {
      try {
        ops.rename(old, target);
      } catch {
        // 改回也失败：旧条目留在点开头的 old 名下，下次重建开头被清理；这里只报告
      }
    }
    ops.rm(tmp);
    return errText(e);
  }
  if (old) {
    try {
      ops.rm(old);
    } catch {
      // 删不掉的 old 残留下次清理
    }
  }
  return undefined;
}

// 原子复制：复制到 tmp，成功后换入。返回错误说明（成功为 undefined）。
export function atomicCopy(src: string, target: string, ops: FsOps): string | undefined {
  const tmp = tempPathFor(target);
  try {
    ops.copyDir(src, tmp);
  } catch (e) {
    ops.rm(tmp);
    return errText(e);
  }
  return swapIn(tmp, target, ops);
}

// 清理视图目录里本系统留下的 tmp / old 残留，不动其他隐藏项。返回被清理的路径。
export function cleanResidue(viewDir: string, ops: FsOps): string[] {
  if (!ops.exists(viewDir)) return [];
  const removed: string[] = [];
  for (const e of ops.readdir(viewDir)) {
    if (!RESIDUE.test(e)) continue;
    const p = join(viewDir, e);
    try {
      ops.rm(p);
      removed.push(p);
    } catch {
      // 清理失败不影响本次重建
    }
  }
  return removed;
}

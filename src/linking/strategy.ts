// 视图条目的落地策略（design D6）。
//
// - link = symlink：dir 风格按“symlink → 复制”落地（复制为原子复制）；contents 风格仍走 materialize 里的旧逻辑。
// - link = auto：按适配描述 link.auto[platform]（缺省 default，再缺省 symlink → copy）依次尝试；
//   junction 只在 win32 上尝试。contents 风格下 symlink 一步仍是“真实目录 + 内部文件 symlink”，
//   junction 与 copy 是整个技能目录一个条目。
// - 每一步都先在点开头的临时名下准备，成功后原子换入；失败保留原条目并给出该技能的错误动作，不抛出。
import { join, resolve } from 'node:path';
import type { AgentAdapter, LinkKind } from '../adapters/schema.js';
import { atomicCopy, swapIn, tempPathFor } from './atomic-copy.js';
import type { FsOps } from './fs-ops.js';

export type LinkStyle = 'dir' | 'contents';

export function autoOrderFor(adapter: AgentAdapter, platform: NodeJS.Platform): LinkKind[] {
  const auto = adapter.skills.link.auto;
  const order = auto[platform] ?? auto.default ?? ['symlink', 'copy'];
  return order.filter((k) => k !== 'junction' || platform === 'win32');
}

function buildContents(src: string, tmp: string, ops: FsOps): void {
  ops.mkdir(tmp);
  for (const entry of ops.readdir(src)) ops.symlink(join(src, entry), join(tmp, entry));
}

// 依次尝试 order 中的方式，返回一条动作句子。
export function placeEntry(
  srcIn: string,
  target: string,
  order: LinkKind[],
  style: LinkStyle,
  ops: FsOps,
): string {
  const src = resolve(srcIn); // junction 要求绝对路径
  const failed: string[] = [];
  for (const kind of order) {
    if (kind === 'copy') {
      const err = atomicCopy(src, target, ops);
      if (err) return `复制失败 ${target}: ${err}（保留原条目）`;
      return failed.length
        ? `copy(${failed.join('、')} 不可用，已复制) ${srcIn} -> ${target}`
        : `copy ${srcIn} -> ${target}`;
    }
    const tmp = tempPathFor(target);
    try {
      if (kind === 'symlink' && style === 'contents') buildContents(src, tmp, ops);
      else ops.symlink(src, tmp, kind === 'junction' ? 'junction' : 'dir');
    } catch {
      ops.rm(tmp);
      failed.push(kind);
      continue;
    }
    const err = swapIn(tmp, target, ops);
    if (err) return `链接失败 ${target}: ${err}（保留原条目）`;
    if (kind === 'junction') return `junction ${srcIn} -> ${target}`;
    return style === 'contents' ? `symlink(contents) ${srcIn} -> ${target}/` : `symlink ${srcIn} -> ${target}`;
  }
  return `链接失败 ${target}: ${failed.join('、')} 不可用（保留原条目）`;
}

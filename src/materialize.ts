import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { join } from 'node:path';
import type { LinkKind } from './adapters/schema.js';
import { cleanResidue } from './linking/atomic-copy.js';
import { realFs, type FsOps } from './linking/fs-ops.js';
import { placeEntry } from './linking/strategy.js';
import type { LinkMode, ResolvedSkill } from './types.js';

// 备份与恢复已改为链接感知（linking/backup.ts），这里保留原导出名
export { backupView, restoreView } from './linking/backup.js';

export interface MaterializeOptions {
  // link = auto 时的尝试顺序（由调用方按适配描述与平台给出）
  autoOrder?: LinkKind[];
  // 测试注入
  ops?: FsOps;
  // 按锁收窄（scene-model 任务 4.3）：prune 为假时，只移除这里列出的（.skills.lock 记录过的）解析集外条目；
  // 用户手放的条目保留。prune 为真时不起作用。
  narrowTo?: Set<string>;
}

function isSymlink(p: string): boolean {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

// 把解析集物化进视图目录（重建：先移除多余项，再建立链接）
// marker：受管技能判定文件（默认来自 profile，如 SKILL.md；Cursor 类为 .mdc）。
// linkStyle：
//  - 'dir'：整个技能目录 symlink（pnpm 式，要求消费方跟随目录 symlink）
//  - 'contents'：真实目录 + 内部分文件 symlink（兼容不跟随目录 symlink 的工具，如 Claude Code）
export function materialize(
  skills: ResolvedSkill[],
  link: LinkMode,
  prune: boolean,
  dryRun: boolean,
  viewDir: string,
  marker: string = 'SKILL.md',
  linkStyle: 'dir' | 'contents' = 'dir',
  opts: MaterializeOptions = {},
): string[] {
  const actions: string[] = [];
  const ops = opts.ops ?? realFs;
  // 清理上次中断留下的原子换入残留（只认本系统的精确命名模式）
  if (!dryRun) for (const p of cleanResidue(viewDir, ops)) actions.push(`已清理残留 ${p}`);
  // 仅把"含 marker 的目录"视为受管技能；隐藏文件 / .bak / 元数据(*.json) 永不 prune
  const isSkillEntry = (e: string): boolean => {
    if (e.startsWith('.')) return false;
    if (e.includes('.bak')) return false;
    const p = join(viewDir, e);
    try {
      if (!statSync(p).isDirectory()) return false;
    } catch {
      return false;
    }
    return existsSync(join(p, marker));
  };
  const current = existsSync(viewDir)
    ? readdirSync(viewDir).filter(isSkillEntry)
    : [];
  const wanted = new Set(skills.map((s) => s.name));

  // 1) 移除不在解析集的视图项
  for (const e of current) {
    if (wanted.has(e)) continue;
    const target = join(viewDir, e);
    if (prune || opts.narrowTo?.has(e)) {
      if (dryRun) actions.push(`[dry-run] 将移除 ${target}`);
      else {
        rmSync(target, { recursive: true, force: true });
        actions.push(`已移除 ${target}`);
      }
    } else {
      actions.push(`(未 prune，保留) ${target}`);
    }
  }

  // 2) 建立解析集的链接（dry-run 不创建视图目录）
  if (!dryRun) mkdirSync(viewDir, { recursive: true });
  for (const s of skills) {
    const target = join(viewDir, s.name);
    const src = s.dir;
    if (dryRun) {
      actions.push(`[dry-run] 将 ${link} ${src} -> ${target}`);
      continue;
    }
    if (link === 'auto') {
      actions.push(placeEntry(src, target, opts.autoOrder ?? ['symlink', 'copy'], linkStyle, ops));
      continue;
    }
    if (link === 'symlink' && linkStyle === 'dir') {
      // 先在临时名下建链接再换入；symlink 不可用时原子复制，句子与改动前相同
      actions.push(placeEntry(src, target, ['symlink', 'copy'], 'dir', ops));
      continue;
    }
    if (existsSync(target) || isSymlink(target)) {
      rmSync(target, { recursive: true, force: true });
    }
    if (link === 'copy') {
      cpSync(src, target, { recursive: true, dereference: true });
      actions.push(`copy ${src} -> ${target}`);
    } else if (linkStyle === 'contents') {
      // 真实目录 + 内部分文件/目录 symlink：消费方扫描到一个真实目录，
      // 里面的 SKILL.md 等是文件级 symlink（所有读取器都跟随），单一真源不丢。
      mkdirSync(target, { recursive: true });
      let copied = false;
      for (const entry of readdirSync(src)) {
        const linkPath = join(target, entry);
        const entrySrc = join(src, entry);
        if (existsSync(linkPath) || isSymlink(linkPath)) {
          rmSync(linkPath, { recursive: true, force: true });
        }
        try {
          symlinkSync(entrySrc, linkPath);
        } catch {
          // Windows 无创建 symlink 权限等：与 dir 模式一致，退化为复制，避免同步中途留下半成品
          cpSync(entrySrc, linkPath, { recursive: true, dereference: true });
          copied = true;
        }
      }
      actions.push(
        copied
          ? `copy(contents，symlink 不可用，已复制) ${src} -> ${target}/`
          : `symlink(contents) ${src} -> ${target}/`,
      );
    }
  }
  return actions;
}

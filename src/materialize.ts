import {
  copyFileSync,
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
import { SKILL_MARKER, VIEW_DIR } from './config.js';
import type { ResolvedSkill } from './types.js';

function isSymlink(p: string): boolean {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

// sync 前备份当前视图（复制，不破坏原目录）
export function backupView(viewDir: string = VIEW_DIR): string {
  if (!existsSync(viewDir)) return '';
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const bak = `${viewDir}.bak.${ts}`;
  cpSync(viewDir, bak, { recursive: true });
  return bak;
}

// 把解析集物化进视图目录（重建：先移除多余项，再建立链接）
// marker：受管技能判定文件（默认来自 profile，如 SKILL.md；Cursor 类为 .mdc）。
// linkStyle：
//  - 'dir'：整个技能目录 symlink（pnpm 式，要求消费方跟随目录 symlink）
//  - 'contents'：真实目录 + 内部分文件 symlink（兼容不跟随目录 symlink 的工具，如 Claude Code）
export function materialize(
  skills: ResolvedSkill[],
  link: 'symlink' | 'copy',
  prune: boolean,
  dryRun: boolean,
  viewDir: string = VIEW_DIR,
  marker: string = SKILL_MARKER,
  linkStyle: 'dir' | 'contents' = 'dir',
): string[] {
  const actions: string[] = [];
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
    if (prune) {
      if (dryRun) actions.push(`[dry-run] 将移除 ${target}`);
      else {
        rmSync(target, { recursive: true, force: true });
        actions.push(`已移除 ${target}`);
      }
    } else {
      actions.push(`(未 prune，保留) ${target}`);
    }
  }

  // 2) 建立解析集的链接
  mkdirSync(viewDir, { recursive: true });
  for (const s of skills) {
    const target = join(viewDir, s.name);
    const src = s.dir;
    if (dryRun) {
      actions.push(`[dry-run] 将 ${link} ${src} -> ${target}`);
      continue;
    }
    if (existsSync(target) || isSymlink(target)) {
      rmSync(target, { recursive: true, force: true });
    }
    if (link === 'copy') {
      cpSync(src, target, { recursive: true });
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
          cpSync(entrySrc, linkPath, { recursive: true });
          copied = true;
        }
      }
      actions.push(
        copied
          ? `copy(contents，symlink 不可用，已复制) ${src} -> ${target}/`
          : `symlink(contents) ${src} -> ${target}/`,
      );
    } else {
      let copied = false;
      try {
        symlinkSync(src, target, 'dir');
      } catch {
        // 跨文件系统 / Windows 兜底：复制
        cpSync(src, target, { recursive: true });
        copied = true;
      }
      actions.push(
        copied ? `copy(symlink 不可用，已复制) ${src} -> ${target}` : `symlink ${src} -> ${target}`,
      );
    }
  }
  return actions;
}

// 从备份恢复视图
export function restoreView(bakPath: string, viewDir: string = VIEW_DIR): string[] {
  const actions: string[] = [];
  if (!existsSync(bakPath)) {
    actions.push(`备份不存在: ${bakPath}`);
    return actions;
  }
  if (existsSync(viewDir)) rmSync(viewDir, { recursive: true, force: true });
  cpSync(bakPath, viewDir, { recursive: true });
  actions.push(`已恢复视图 <- ${bakPath}`);
  return actions;
}

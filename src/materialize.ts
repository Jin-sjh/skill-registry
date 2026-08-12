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
import { VIEW_DIR } from './config.js';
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
export function materialize(
  skills: ResolvedSkill[],
  link: 'symlink' | 'copy',
  prune: boolean,
  dryRun: boolean,
  viewDir: string = VIEW_DIR,
): string[] {
  const actions: string[] = [];
  // 仅把"含 SKILL.md 的目录"视为受管技能；隐藏文件 / .bak / 元数据(*.json) 永不 prune
  const isSkillEntry = (e: string): boolean => {
    if (e.startsWith('.')) return false;
    if (e.includes('.bak')) return false;
    const p = join(viewDir, e);
    try {
      if (!statSync(p).isDirectory()) return false;
    } catch {
      return false;
    }
    return existsSync(join(p, 'SKILL.md'));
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
    if (link === 'symlink') {
      try {
        symlinkSync(src, target, 'dir');
      } catch {
        // 跨文件系统 / Windows 兜底：复制
        cpSync(src, target, { recursive: true });
      }
    } else {
      cpSync(src, target, { recursive: true });
    }
    actions.push(`${link} ${src} -> ${target}`);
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

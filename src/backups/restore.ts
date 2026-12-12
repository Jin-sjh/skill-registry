// 视图与投影文件的恢复（registry-foundation design D8）：恢复之前先给当前内容做一份备份，恢复本身也能撤销。
// 技能备份（卸载、更新）要改注册表与来源索引，在 service/backups.ts。
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { LinkKind } from '../adapters/schema.js';
import { LINKS_MANIFEST, backupView, restoreView } from '../linking/backup.js';

export const stampOf = (now: Date): string => now.toISOString().replace(/[:.]/g, '-');

export interface PrimitiveRestore {
  saved?: string; // 恢复前当前内容的备份；目标原本不存在时为空
  lines: string[];
}

// 投影文件：当前文件复制到 <file>.bak.<时间戳>，再把备份复制回目标。
export function restoreFileBackup(path: string, target: string, now: Date = new Date()): PrimitiveRestore {
  let saved: string | undefined;
  if (existsSync(target)) {
    saved = `${target}.bak.${stampOf(now)}`;
    copyFileSync(target, saved);
  }
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(path, target);
  return { saved, lines: [`已恢复 ${target} <- ${path}`] };
}

// 视图：当前视图先备份（与 sync 相同的 backupView），再按“备份与恢复保留链接”的规则恢复。
export function restoreViewBackup(path: string, viewDir: string, order: readonly LinkKind[]): PrimitiveRestore {
  const saved = backupView(viewDir) || undefined;
  return { saved, lines: restoreView(path, viewDir, order) };
}

// 视图备份里的顶层条目（含链接清单里记录的链接），预览用。
export function viewBackupEntries(path: string): string[] {
  const names = new Set(readdirSync(path).filter((n) => n !== LINKS_MANIFEST && !n.startsWith('.')));
  const manifest = join(path, LINKS_MANIFEST);
  if (existsSync(manifest)) {
    try {
      const { links } = JSON.parse(readFileSync(manifest, 'utf8')) as { links: Array<{ path: string }> };
      for (const l of links) names.add(l.path.split('/')[0]);
    } catch {
      // 清单损坏：只列真实条目
    }
  }
  return [...names].sort();
}

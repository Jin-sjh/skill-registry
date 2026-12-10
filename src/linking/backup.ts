// 链接感知的视图备份与恢复（design D6）。
//
// 视图里没有符号链接 / junction 时，备份与恢复与改动前完全相同（cpSync 整体复制）。
// 有链接时：真实目录与文件照常复制，链接不复制内容，而是把“相对路径 → 目标路径”记入
// 备份目录内的点开头清单 .skills-links.json；恢复时先还原真实内容，再重建链接。
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

export const LINKS_MANIFEST = '.skills-links.json';

interface LinkRecord {
  path: string; // 相对视图目录，用 / 分隔
  target: string; // 绝对路径
}

function isLink(p: string): boolean {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

function collectLinks(root: string, dir: string = root, out: LinkRecord[] = []): LinkRecord[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    const st = lstatSync(p);
    if (st.isSymbolicLink()) {
      out.push({ path: relative(root, p).split('\\').join('/'), target: resolve(dirname(p), readlinkSync(p)) });
    } else if (st.isDirectory()) {
      collectLinks(root, p, out);
    }
  }
  return out;
}

// 只复制真实内容，跳过链接
function copyReal(src: string, dst: string): void {
  mkdirSync(dst, { recursive: true });
  for (const e of readdirSync(src)) {
    const s = join(src, e);
    const d = join(dst, e);
    const st = lstatSync(s);
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) copyReal(s, d);
    else copyFileSync(s, d);
  }
}

// sync 前备份当前视图（复制，不破坏原目录）
export function backupView(viewDir: string): string {
  if (!existsSync(viewDir)) return '';
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const bak = `${viewDir}.bak.${ts}`;
  const links = collectLinks(viewDir);
  if (links.length === 0) {
    cpSync(viewDir, bak, { recursive: true });
    return bak;
  }
  copyReal(viewDir, bak);
  writeFileSync(join(bak, LINKS_MANIFEST), JSON.stringify({ schema: 1, links }, null, 2) + '\n');
  return bak;
}

// 重建一个链接：symlink → junction（仅 win32 且目标是目录）→ 复制。返回动作句子。
function relink(rec: LinkRecord, viewDir: string, platform: NodeJS.Platform): string {
  const at = join(viewDir, ...rec.path.split('/'));
  if (!existsSync(rec.target)) return `悬空链接未恢复 ${at} -> ${rec.target}（目标不存在）`;
  mkdirSync(dirname(at), { recursive: true });
  if (existsSync(at) || isLink(at)) rmSync(at, { recursive: true, force: true });
  const isDir = statSync(rec.target).isDirectory();
  try {
    symlinkSync(rec.target, at, isDir ? 'dir' : 'file');
    return `已恢复链接(symlink) ${at} -> ${rec.target}`;
  } catch {
    // 继续尝试 junction
  }
  if (isDir && platform === 'win32') {
    try {
      symlinkSync(rec.target, at, 'junction');
      return `已恢复链接(junction) ${at} -> ${rec.target}`;
    } catch {
      // 继续复制
    }
  }
  cpSync(rec.target, at, { recursive: true });
  return `链接无法重建，已复制 ${at} <- ${rec.target}`;
}

// 从备份恢复视图
export function restoreView(bakPath: string, viewDir: string, platform: NodeJS.Platform = process.platform): string[] {
  const actions: string[] = [];
  if (!existsSync(bakPath)) {
    actions.push(`备份不存在: ${bakPath}`);
    return actions;
  }
  if (existsSync(viewDir)) rmSync(viewDir, { recursive: true, force: true });
  const manifest = join(bakPath, LINKS_MANIFEST);
  if (!existsSync(manifest)) {
    cpSync(bakPath, viewDir, { recursive: true });
    actions.push(`已恢复视图 <- ${bakPath}`);
    return actions;
  }
  const { links } = JSON.parse(readFileSync(manifest, 'utf-8')) as { links: LinkRecord[] };
  copyReal(bakPath, viewDir);
  rmSync(join(viewDir, LINKS_MANIFEST), { force: true });
  actions.push(`已恢复视图 <- ${bakPath}`);
  for (const rec of links) actions.push(relink(rec, viewDir, platform));
  return actions;
}

// 链接相关的文件系统操作，集中成可注入的接口，测试可用它模拟 EPERM / EBUSY / 中途 I/O 失败。
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, symlinkSync } from 'node:fs';

export interface FsOps {
  symlink(src: string, dst: string, type?: 'dir' | 'file' | 'junction'): void;
  copyDir(src: string, dst: string): void;
  rename(from: string, to: string): void;
  rm(p: string): void;
  mkdir(p: string): void;
  readdir(p: string): string[];
  exists(p: string): boolean; // 含悬空链接
}

export const realFs: FsOps = {
  symlink: (src, dst, type) => symlinkSync(src, dst, type),
  copyDir: (src, dst) => cpSync(src, dst, { recursive: true, dereference: true }),
  rename: (from, to) => renameSync(from, to),
  // 对符号链接与 junction 只删链接本身（Node 24 实测；Electron 运行时见 real-links 测试）
  rm: (p) => rmSync(p, { recursive: true, force: true }),
  mkdir: (p) => mkdirSync(p, { recursive: true }),
  readdir: (p) => readdirSync(p),
  exists: (p) => {
    if (existsSync(p)) return true;
    try {
      lstatSync(p);
      return true;
    } catch {
      return false;
    }
  },
};

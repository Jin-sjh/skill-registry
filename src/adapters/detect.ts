// Agent 检测：只调用 exists，不创建、不读取目录内容，更不执行任何程序。
// “已检测到”沿用 desktop-agent-selection 的规则（视图目录的上级存在，含主目录与磁盘根的特例）；
// 可执行文件只作为附带证据，不改变“已检测到”的结果。

import { existsSync } from 'node:fs';
import { dirname, posix, resolve, win32 } from 'node:path';
import { expandHome } from './load.js';
import type { AgentAdapter } from './schema.js';

export interface DetectOptions {
  exists?: (path: string) => boolean;
  home: string;
  platform?: NodeJS.Platform;
}

// 旧规则：上级是主目录或磁盘根目录时，上级一定存在，改查视图目录自身；Windows 上路径比较不区分大小写。
export function detectionTarget(viewDir: string, home: string, platform: NodeJS.Platform = process.platform): string {
  const parent = dirname(viewDir);
  const norm = (p: string): string => (platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
  const isRoot = dirname(parent) === parent;
  return isRoot || norm(parent) === norm(home) ? viewDir : parent;
}

// 描述的“已检测到”：有显式 dirs 时任一存在即可（内置描述的 dirs 与旧规则逐 Agent 等价，由测试守住）；
// 没有时由技能视图目录按旧规则推导。
export function isDetected(adapter: AgentAdapter, opts: DetectOptions): boolean {
  const exists = opts.exists ?? existsSync;
  const dirs = adapter.detect.dirs;
  if (dirs && dirs.length) return dirs.some((d) => exists(expandHome(d, opts.home)));
  const viewDir = expandHome(adapter.skills.user, opts.home);
  return exists(detectionTarget(viewDir, opts.home, opts.platform));
}

// 在注入的 PATH / PATHEXT 里查可执行文件是否存在（只查文件存在，不执行）。返回找到的第一个完整路径。
export function findExecutable(
  names: readonly string[],
  env: Record<string, string | undefined>,
  platform: NodeJS.Platform,
  exists: (path: string) => boolean = existsSync,
): string | undefined {
  const isWin = platform === 'win32';
  const pathMod = isWin ? win32 : posix;
  const sep = isWin ? ';' : ':';
  const rawPath = (isWin ? (env.PATH ?? env.Path ?? env.path) : env.PATH) ?? '';
  const dirs = rawPath.split(sep).filter(Boolean);
  const exts = isWin
    ? (env.PATHEXT ?? env.Pathext ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    : [''];
  for (const dir of dirs) {
    for (const name of names) {
      for (const ext of exts) {
        const candidate = pathMod.join(dir, name + ext);
        if (exists(candidate)) return candidate;
      }
    }
  }
  return undefined;
}

export interface AgentDetection {
  name: string;
  installed: boolean;
  // 附带证据：可执行文件是否在 PATH 中找到（仅信息）
  executable?: { found: boolean; path?: string };
}

export function detectAdapters(adapters: readonly AgentAdapter[], opts: DetectOptions & { env?: Record<string, string | undefined> }): AgentDetection[] {
  const exists = opts.exists ?? existsSync;
  const platform = opts.platform ?? process.platform;
  const env = opts.env ?? process.env;
  return adapters.map((a) => {
    let installed = false;
    try {
      installed = isDetected(a, { ...opts, exists, platform });
    } catch {
      installed = false;
    }
    const entry: AgentDetection = { name: a.name, installed };
    if (a.detect.executables.length) {
      const path = findExecutable(a.detect.executables, env, platform, exists);
      entry.executable = path ? { found: true, path } : { found: false };
    }
    return entry;
  });
}

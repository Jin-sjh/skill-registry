// 命令行测试共用：在进程内运行 runCli，收集 stdout / stderr。主目录、环境变量、当前目录全部注入，
// 不读写用户真实目录。当前目录放一个 .git 标记，使项目根停在临时目录，不会向上找到别的项目。
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { format } from 'node:util';
import { vi } from 'vitest';
import { runCli, runCliAsync } from '../src/cli/entry.js';

export interface CliRun {
  code: number;
  out: string;
  err: string;
}

export function makeCwd(base: string): string {
  const cwd = join(base, 'work');
  mkdirSync(join(cwd, '.git'), { recursive: true });
  return cwd;
}

export function cli(args: string[], opts: { home: string; cwd: string; env?: Record<string, string | undefined> }): CliRun {
  const out: string[] = [];
  const err: string[] = [];
  const logSpy = vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void out.push(format(...a)));
  const errSpy = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void err.push(format(...a)));
  try {
    const code = runCli(args, { home: opts.home, cwd: opts.cwd, env: opts.env ?? {} });
    return { code, out: out.join('\n'), err: err.join('\n') };
  } finally {
    logSpy.mockRestore();
    errSpy.mockRestore();
  }
}

// 异步命令（install、update）。fetch / githubApi 用来把下载指向本机的测试服务。
export async function cliAsync(
  args: string[],
  opts: { home: string; cwd: string; env?: Record<string, string | undefined>; fetch?: typeof fetch; githubApi?: string },
): Promise<CliRun> {
  const out: string[] = [];
  const err: string[] = [];
  const logSpy = vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void out.push(format(...a)));
  const errSpy = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void err.push(format(...a)));
  try {
    const code = await runCliAsync(args, { home: opts.home, cwd: opts.cwd, env: opts.env ?? {}, fetch: opts.fetch, githubApi: opts.githubApi });
    return { code, out: out.join('\n'), err: err.join('\n') };
  } finally {
    logSpy.mockRestore();
    errSpy.mockRestore();
  }
}

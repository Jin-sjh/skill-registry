// registry-foundation C6 任务 7.5：Windows 上真实的“目录被占用”。目标目录里保持一个打开的文件句柄，
// 改名会以 EPERM 失败（本机实测）。验证更新、卸载、恢复卸载备份的改名失败会中止，注册表与来源索引不变。
// 安装不在其中：安装只把临时目录改名到一个尚不存在的版本目录，没有可以事先占用的目标；安装换入失败的回滚由 registry-txn 的注入测试覆盖。
// 全部在临时目录内进行，不触碰真实用户目录。
import { closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createClient } from '../src/sdk/index.js';
import { cliAsync, makeCwd } from './_cli.js';

const win = process.platform === 'win32';
let base: string;
let home: string;
let cwd: string;
let registry: string;
let src: string;
let fd: number | undefined;
beforeEach(async () => {
  base = mkdtempSync(join(tmpdir(), 'real-rename-'));
  home = join(base, 'home');
  cwd = makeCwd(base);
  registry = join(home, '.skills-registry');
  src = join(base, 'src');
  mkdirSync(src);
  writeFileSync(join(src, 'SKILL.md'), '---\nname: demo\nversion: 1.0.0\n---\n# demo\n');
  const c = createClient({ agent: 'claude-code', home, env: {} });
  c.settings.set({ mode: 'strict', link: 'copy' });
  await cli('install', src, '--apply');
});
afterEach(() => {
  if (fd !== undefined) closeSync(fd);
  fd = undefined;
  rmSync(base, { recursive: true, force: true });
});

const cli = (...args: string[]) => cliAsync(['--agent', 'claude-code', ...args], { home, cwd });
const json = async (...args: string[]) => JSON.parse((await cli('--json', ...args)).out);
function snapshot(root: string): string[] {
  const out: string[] = [];
  const walk = (abs: string, rel: string): void => {
    for (const name of readdirSync(abs).sort()) {
      const a = join(abs, name);
      const r = rel ? `${rel}/${name}` : name;
      const st = lstatSync(a);
      if (st.isSymbolicLink()) out.push(`${r} -> ${readlinkSync(a)}`);
      else if (st.isDirectory()) {
        out.push(`${r}/`);
        walk(a, r);
      } else out.push(`${r} = ${readFileSync(a, 'utf8')}`);
    }
  };
  walk(root, '');
  return out;
}
const hold = (file: string): void => {
  fd = openSync(file, 'r');
};

describe.skipIf(!win)('真实占用：改名失败即中止，注册表不变', () => {
  it('卸载：版本目录里有打开的文件', async () => {
    const before = snapshot(registry);
    hold(join(registry, 'demo', '1.0.0', 'SKILL.md'));
    const data = (await json('uninstall', 'demo', '--apply', '--force')).data;
    expect(data).toMatchObject({ status: 'failed', code: 'busy' });
    expect(data.message).toContain('目录被占用');
    expect(snapshot(registry)).toEqual(before);
  });

  it('更新（同版本替换）：版本目录里有打开的文件', async () => {
    writeFileSync(join(src, 'SKILL.md'), '---\nname: demo\nversion: 1.0.0\n---\n# demo changed\n');
    const before = snapshot(registry);
    hold(join(registry, 'demo', '1.0.0', 'SKILL.md'));
    const data = (await json('update', 'demo', '--apply')).data;
    expect(data).toMatchObject({ status: 'failed', code: 'busy' });
    expect(snapshot(registry)).toEqual(before);
  });

  it('恢复卸载备份：备份内容里有打开的文件', async () => {
    await cli('uninstall', 'demo', '--apply', '--force');
    const c = createClient({ agent: 'claude-code', home, env: {} });
    const b = c.backups.list().find((x) => x.kind === 'uninstall')!;
    const before = snapshot(registry);
    hold(join(b.path, 'content', 'SKILL.md'));
    const data = (await json('restore', b.id, '--apply')).data;
    expect(data).toMatchObject({ status: 'failed', code: 'busy' });
    expect(snapshot(registry)).toEqual(before);
    expect(existsSync(join(registry, 'demo', '1.0.0'))).toBe(false);
  });

  it('句柄关闭后重试成功', async () => {
    hold(join(registry, 'demo', '1.0.0', 'SKILL.md'));
    expect((await json('uninstall', 'demo', '--apply', '--force')).data.status).toBe('failed');
    closeSync(fd!);
    fd = undefined;
    expect((await json('uninstall', 'demo', '--apply', '--force')).data.status).toBe('ok');
  });
});

// 阶段 5 审查：命令结束时删除暂存目录是尽力而为的。目录里有打开的文件时不抛错（否则会把已成功的安装报成失败），
// 留下的目录由一小时后的残留清理收走。
// Node 打开文件时允许共享删除，占不住删除；这里用 PowerShell 以“只共享读”打开，模拟杀毒软件等程序的占用（本机实测 rmSync 抛 EPERM）。
describe.skipIf(!win)('暂存目录被占用时的清理', () => {
  it('removeStaging 不抛错，返回 false；占用解除后可以删掉', async () => {
    const { removeStaging } = await import('../src/registry/txn.js');
    const dir = join(base, '.tmp-install-1-1');
    mkdirSync(dir);
    const file = join(dir, 'README.md');
    writeFileSync(file, 'x');
    const ps = spawn('powershell.exe', ['-NoProfile', '-Command', `$h=[System.IO.File]::Open('${file}','Open','Read','Read'); Write-Output ready; [Console]::In.ReadLine() | Out-Null; $h.Close()`]);
    try {
      await new Promise((r) => ps.stdout.once('data', r));
      expect(() => rmSync(dir, { recursive: true, force: true })).toThrow(); // 前提：确实占住了
      let result: boolean | undefined;
      expect(() => (result = removeStaging(dir))).not.toThrow();
      expect(result).toBe(false);
    } finally {
      ps.stdin.end('\n');
      await new Promise((r) => ps.on('exit', r));
    }
    expect(removeStaging(dir)).toBe(true);
    expect(existsSync(dir)).toBe(false);
  }, 30_000);
});

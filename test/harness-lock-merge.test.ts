// registry-foundation C0：I-003（harness 锁合并时保留旧值）的复现测试。
// 断言的是修复前的现状；C1（任务 2.7）按 backup-restore 规格“harness 恢复回到投影前的配置”改写断言。
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createClient } from '../src/sdk/index.js';
import { readHarnessLock } from '../src/lock.js';

const homes: string[] = [];
afterEach(() => {
  for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true });
});

function setup() {
  const home = mkdtempSync(join(tmpdir(), 'sr-lockmerge-'));
  homes.push(home);
  const env = {
    USERPROFILE: home,
    HOME: home,
    APPDATA: join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: join(home, 'AppData', 'Local'),
  };
  const c = createClient({ agent: 'workbuddy', home, env });
  c.mcp.add({ name: 'demo-search', type: 'stdio', command: 'npx', args: ['-y', 'mcp-search'] });
  for (const h of ['dev', 'other']) {
    c.harness.add(h, { scene: 'general' });
    c.harness.addMcp(h, 'demo-search');
  }
  c.harness.setModel('dev', 'model-dev');
  c.harness.setModel('other', 'model-other');
  const lockPath = c.context.paths.harnessLockFile;
  return { c, lockPath };
}

describe('I-003 现状：mergeLock 对除 managedMcp 外的字段都保留旧值', () => {
  it('目标文件被删除后再投影，锁仍指向第一次的备份，restore 用它覆盖当前文件', () => {
    const { c, lockPath } = setup();
    c.harness.use('dev', { dryRun: false });
    const mcpFile = readHarnessLock(lockPath)!.mcpFile!;
    writeFileSync(mcpFile, JSON.stringify({ mcpServers: { handmade: { command: 'python' } } }, null, 2));
    c.harness.use('dev', { dryRun: false }); // 第二次投影：备份了“手写 + 投影”的内容
    const firstBackup = readHarnessLock(lockPath)!.mcpBackup;
    expect(firstBackup).toBeTruthy();

    rmSync(mcpFile);
    c.harness.use('dev', { dryRun: false }); // 目标不存在，本次没有备份
    const lock = readHarnessLock(lockPath)!;
    expect(lock.mcpBackup).toBe(firstBackup); // 现状：保留了过时的备份路径
    const current = readFileSync(mcpFile, 'utf8');

    const r = c.harness.restore('dev');
    expect(r.status).toBe('ok');
    // 现状：当前文件被过时备份覆盖
    expect(readFileSync(mcpFile, 'utf8')).toBe(readFileSync(firstBackup!, 'utf8'));
    expect(readFileSync(mcpFile, 'utf8')).not.toBe(current);
  });

  it('同一 harness 连续投影，锁保留第一次投影前的备份', () => {
    const { c, lockPath } = setup();
    c.harness.use('dev', { dryRun: false });
    const mcpFile = readHarnessLock(lockPath)!.mcpFile!;
    const original = JSON.stringify({ mcpServers: { handmade: { command: 'python' } } }, null, 2);
    writeFileSync(mcpFile, original);
    c.harness.use('dev', { dryRun: false });
    const first = readHarnessLock(lockPath)!.mcpBackup!;
    c.harness.use('dev', { dryRun: false });
    expect(readHarnessLock(lockPath)!.mcpBackup).toBe(first);
    expect(readFileSync(first, 'utf8')).toBe(original);
  });

  it('切换到另一个 harness 后，锁里的 harness 名与模型仍是旧的', () => {
    const { c, lockPath } = setup();
    c.harness.use('dev', { dryRun: false });
    const before = readHarnessLock(lockPath)!;
    expect(before.harness).toBe('dev');
    expect(before.model).toBe('model-dev');
    c.harness.use('other', { dryRun: false });
    const after = readHarnessLock(lockPath)!;
    expect(after.harness).toBe('dev'); // 现状：没有更新为 other
    expect(after.model).toBe('model-dev'); // 现状：没有更新为 model-other
    // 实际写进目标文件的是 other 的模型
    expect(readFileSync(after.modelFile!, 'utf8')).toContain('model-other');
  });
});

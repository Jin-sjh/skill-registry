// registry-foundation：I-003（harness 锁合并时保留旧值）。C0 先按缺陷现状断言，C1（任务 2.7）修复后改为
// backup-restore 规格“harness 恢复回到投影前的配置”的场景（方案 A）。
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
    SKILLS_LEGACY_WRITES: '1', // scene-model 任务 7.8：固定旧 harness 投影引擎的行为，打开自动迁移后只在内部旧写入模式下可达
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

describe('harness 恢复回到投影前的配置（I-003，方案 A）', () => {
  it('同一 harness 连续投影：restore 回到第一次投影之前的内容', () => {
    const { c, lockPath } = setup();
    // 目标文件先由用户手写
    const target = join(c.context.home, '.workbuddy', '.mcp.json');
    const original = JSON.stringify({ mcpServers: { handmade: { command: 'python' } } }, null, 2);
    mkdirSync(join(c.context.home, '.workbuddy'), { recursive: true });
    writeFileSync(target, original);

    c.harness.use('dev', { dryRun: false });
    const lock1 = readHarnessLock(lockPath)!;
    expect(lock1.mcpFile).toBe(target);
    const first = lock1.mcpBackup!;
    expect(readFileSync(first, 'utf8')).toBe(original);

    c.harness.use('dev', { dryRun: false });
    expect(readHarnessLock(lockPath)!.mcpBackup).toBe(first); // 保留第一次投影前的备份

    expect(c.harness.restore('dev').status).toBe('ok');
    expect(readFileSync(target, 'utf8')).toBe(original);
  });

  it('目标文件被删除后再投影：备份路径清空，restore 不用过时备份覆盖当前文件', () => {
    const { c, lockPath } = setup();
    c.harness.use('dev', { dryRun: false });
    const lock0 = readHarnessLock(lockPath)!;
    const mcpFile = lock0.mcpFile!;
    const modelFile = lock0.modelFile!;
    writeFileSync(mcpFile, JSON.stringify({ mcpServers: { handmade: { command: 'python' } } }, null, 2));
    c.harness.use('dev', { dryRun: false });
    expect(readHarnessLock(lockPath)!.mcpBackup).toBeTruthy();

    rmSync(mcpFile);
    rmSync(modelFile);
    c.harness.use('dev', { dryRun: false }); // 目标都不存在，本次没有备份
    const lock = readHarnessLock(lockPath)!;
    expect(lock.mcpBackup).toBeUndefined();
    expect(lock.modelBackup).toBeUndefined();
    const currentMcp = readFileSync(mcpFile, 'utf8');
    const currentModel = readFileSync(modelFile, 'utf8');

    const r = c.harness.restore('dev');
    expect(r).toMatchObject({ status: 'ok', restored: false, restoredFiles: [] });
    expect(readFileSync(mcpFile, 'utf8')).toBe(currentMcp);
    expect(readFileSync(modelFile, 'utf8')).toBe(currentModel);
  });

  it('只有一侧的目标被删除：那一侧清空，另一侧保留最早的备份', () => {
    const { c, lockPath } = setup();
    c.harness.use('dev', { dryRun: false });
    c.harness.use('dev', { dryRun: false });
    const before = readHarnessLock(lockPath)!;
    expect(before.mcpBackup).toBeTruthy();
    expect(before.modelBackup).toBeTruthy();
    rmSync(before.mcpFile!);
    c.harness.use('dev', { dryRun: false });
    const after = readHarnessLock(lockPath)!;
    expect(after.mcpBackup).toBeUndefined();
    expect(after.modelBackup).toBe(before.modelBackup);
  });

  it('切换到另一个 harness：锁记录新的 harness 名与模型，备份重新记录', () => {
    const { c, lockPath } = setup();
    c.harness.use('dev', { dryRun: false });
    c.harness.use('dev', { dryRun: false });
    const dev = readHarnessLock(lockPath)!;
    expect(dev).toMatchObject({ harness: 'dev', model: 'model-dev' });

    c.harness.use('other', { dryRun: false });
    const other = readHarnessLock(lockPath)!;
    expect(other).toMatchObject({ harness: 'other', model: 'model-other', managedMcp: ['demo-search'] });
    expect(readFileSync(other.modelFile!, 'utf8')).toContain('model-other');
    // 备份是切换时刻的内容（dev 投影后的状态），不是 dev 的旧备份
    expect(other.mcpBackup).toBeTruthy();
    expect(other.mcpBackup).not.toBe(dev.mcpBackup);
    expect(other.modelBackup).not.toBe(dev.modelBackup);
    expect(readFileSync(other.modelBackup!, 'utf8')).toContain('model-dev');
  });

  it('切换到只有模型、没有 MCP 的 harness：受管 MCP 记录保留，MCP 备份不沿用', () => {
    const { c, lockPath } = setup();
    c.harness.add('model-only', { scene: 'general' });
    c.harness.setModel('model-only', 'model-x');
    c.harness.use('dev', { dryRun: false });
    c.harness.use('dev', { dryRun: false });
    const dev = readHarnessLock(lockPath)!;
    c.harness.use('model-only', { dryRun: false });
    const lock = readHarnessLock(lockPath)!;
    expect(lock).toMatchObject({ harness: 'model-only', model: 'model-x' });
    // 目标文件里仍有 dev 写入的受管条目，记录不能丢，否则下次投影无法清理它们
    expect(lock.managedMcp).toEqual(['demo-search']);
    expect(lock.mcpFile).toBe(dev.mcpFile);
    expect(lock.mcpBackup).toBeUndefined();
  });
});

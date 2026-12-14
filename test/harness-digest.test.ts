// registry-foundation C1 任务 2.8：harness.lock 的投影摘要（design D13，规格 health-check“检出投影被外部改动”的数据基础）。
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { afterEach, describe, expect, it } from 'vitest';
import { currentMcpDigest, currentModelDigest, mcpDigestOf } from '../src/harness.js';
import { readHarnessLock, writeHarnessLock } from '../src/lock.js';
import { createClient } from '../src/sdk/index.js';

const homes: string[] = [];
afterEach(() => {
  for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true });
});

function setup(agent = 'workbuddy') {
  const home = mkdtempSync(join(tmpdir(), 'sr-digest-'));
  homes.push(home);
  // scene-model 任务 7.8：本文件固定旧 harness 投影引擎（src/harness.ts）的行为；打开自动迁移后它只在内部旧写入模式下可达
  const env = { USERPROFILE: home, HOME: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'), SKILLS_LEGACY_WRITES: '1' };
  const c = createClient({ agent, home, env });
  c.mcp.add({ name: 'search', type: 'stdio', command: 'npx', args: ['-y', 'mcp-search'], env: { B: '2', A: '1' } });
  c.mcp.add({ name: 'db', type: 'remote', url: 'https://mcp.example.com/db' });
  c.harness.add('dev', { scene: 'general' });
  c.harness.addMcp('dev', 'search');
  c.harness.addMcp('dev', 'db');
  c.harness.setModel('dev', 'model-dev');
  const lockPath = c.context.paths.harnessLockFile;
  const modelConfig = c.context.profile.modelConfig!;
  return { c, lockPath, modelConfig };
}
const DIGEST = /^sha256:[0-9a-f]{64}$/;

describe('投影时记录摘要', () => {
  it('锁里有 mcp_digest 与 model_digest，与从目标文件重算的结果一致', () => {
    const { c, lockPath, modelConfig } = setup();
    c.harness.use('dev', { dryRun: false });
    const lock = readHarnessLock(lockPath)!;
    expect(lock.mcpDigest).toMatch(DIGEST);
    expect(lock.modelDigest).toMatch(DIGEST);
    expect(currentMcpDigest(lock.mcpFile!, lock.managedMcp)).toBe(lock.mcpDigest);
    expect(currentModelDigest(lock.modelFile!, modelConfig, lock.model!)).toBe(lock.modelDigest);
    const raw = parse(readFileSync(lockPath, 'utf8')) as Record<string, unknown>;
    // scene-model 任务 2.7：投影记录改为 schema 2（按目标文件分条），摘要按条记录。原断言 schema 仍为 1 是 registry-foundation 的约束。
    expect(raw.schema).toBe('2');
    const targets = raw.targets as Record<string, unknown>[];
    expect(targets.find((t) => t.file === lock.mcpFile)!.mcp_digest).toBe(lock.mcpDigest);
    expect(targets.find((t) => t.file === lock.modelFile)!.model_digest).toBe(lock.modelDigest);
  });

  it('claude-settings 形状的模型投影同样记录摘要', () => {
    const { c, lockPath, modelConfig } = setup('claude-code');
    c.harness.use('dev', { dryRun: false });
    const lock = readHarnessLock(lockPath)!;
    expect(lock.modelDigest).toMatch(DIGEST);
    expect(currentModelDigest(lock.modelFile!, modelConfig, lock.model!)).toBe(lock.modelDigest);
  });

  it('dry-run 不写锁', () => {
    const { c, lockPath } = setup();
    c.harness.use('dev', { dryRun: true });
    expect(readHarnessLock(lockPath)).toBeUndefined();
  });
});

describe('摘要只反映受管内容', () => {
  it('受管条目的顺序与键的顺序不影响摘要', () => {
    const a = { search: { type: 'stdio', command: 'npx', env: { A: '1', B: '2' } }, db: { url: 'u' } };
    const b = { db: { url: 'u' }, search: { env: { B: '2', A: '1' }, command: 'npx', type: 'stdio' } };
    expect(mcpDigestOf(a, ['search', 'db'])).toBe(mcpDigestOf(b, ['db', 'search']));
    expect(mcpDigestOf(a, ['search'])).not.toBe(mcpDigestOf(a, ['search', 'db']));
  });

  it('用户改了受管条目：摘要改变', () => {
    const { c, lockPath } = setup();
    c.harness.use('dev', { dryRun: false });
    const lock = readHarnessLock(lockPath)!;
    const json = JSON.parse(readFileSync(lock.mcpFile!, 'utf8'));
    json.mcpServers.search.command = 'node';
    writeFileSync(lock.mcpFile!, JSON.stringify(json, null, 2));
    expect(currentMcpDigest(lock.mcpFile!, lock.managedMcp)).not.toBe(lock.mcpDigest);
  });

  it('用户删掉受管条目或整个文件：摘要改变或为 undefined', () => {
    const { c, lockPath } = setup();
    c.harness.use('dev', { dryRun: false });
    const lock = readHarnessLock(lockPath)!;
    const json = JSON.parse(readFileSync(lock.mcpFile!, 'utf8'));
    delete json.mcpServers.db;
    writeFileSync(lock.mcpFile!, JSON.stringify(json, null, 2));
    expect(currentMcpDigest(lock.mcpFile!, lock.managedMcp)).not.toBe(lock.mcpDigest);
    rmSync(lock.mcpFile!);
    expect(currentMcpDigest(lock.mcpFile!, lock.managedMcp)).toBeUndefined();
  });

  it('用户手写了别的 server 或重新排版：摘要不变', () => {
    const { c, lockPath } = setup();
    c.harness.use('dev', { dryRun: false });
    const lock = readHarnessLock(lockPath)!;
    const json = JSON.parse(readFileSync(lock.mcpFile!, 'utf8'));
    json.mcpServers.handmade = { command: 'python' };
    writeFileSync(lock.mcpFile!, JSON.stringify(json));
    expect(currentMcpDigest(lock.mcpFile!, lock.managedMcp)).toBe(lock.mcpDigest);
  });

  it('只改了定义库里的定义、没有重新投影：文件摘要仍与锁一致', () => {
    const { c, lockPath } = setup();
    c.harness.use('dev', { dryRun: false });
    const lock = readHarnessLock(lockPath)!;
    c.mcp.remove('search');
    c.mcp.add({ name: 'search', type: 'stdio', command: 'changed', args: [] });
    expect(currentMcpDigest(lock.mcpFile!, lock.managedMcp)).toBe(lock.mcpDigest);
  });

  it('用户改了模型：模型摘要改变', () => {
    const { c, lockPath, modelConfig } = setup();
    c.harness.use('dev', { dryRun: false });
    const lock = readHarnessLock(lockPath)!;
    const json = JSON.parse(readFileSync(lock.modelFile!, 'utf8'));
    json.availableModels = ['something-else'];
    writeFileSync(lock.modelFile!, JSON.stringify(json));
    expect(currentModelDigest(lock.modelFile!, modelConfig, lock.model!)).not.toBe(lock.modelDigest);
  });
});

describe('兼容', () => {
  it('没有摘要的旧锁可读，摘要为 undefined', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sr-digest-'));
    homes.push(dir);
    const path = join(dir, 'harness.lock');
    writeFileSync(path, 'schema = "1"\nharness = "dev"\nmcp_file = "x"\nmanaged_mcp = ["a"]\n');
    const lock = readHarnessLock(path)!;
    expect(lock.mcpDigest).toBeUndefined();
    expect(lock.modelDigest).toBeUndefined();
    expect(lock.managedMcp).toEqual(['a']);
  });

  it('摘要字段往返', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sr-digest-'));
    homes.push(dir);
    const path = join(dir, 'harness.lock');
    const lock = { schema: '1', harness: 'dev', managedMcp: ['a'], mcpDigest: `sha256:${'a'.repeat(64)}`, modelDigest: `sha256:${'b'.repeat(64)}` };
    writeHarnessLock(lock, path);
    expect(readHarnessLock(path)).toMatchObject(lock);
  });
});

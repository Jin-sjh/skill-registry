// scene-model 任务 2.7：投影记录 schema 2（按目标文件分条）。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { afterEach, describe, expect, it } from 'vitest';
import { projectMcp } from '../src/harness.js';
import {
  legacyHarnessLock,
  projectionBackups,
  readHarnessLock,
  readProjectionLock,
  writeHarnessLock,
  writeProjectionLock,
} from '../src/lock.js';
import type { ProjectionLock } from '../src/lock.js';
import { createClient } from '../src/sdk/index.js';

const homes: string[] = [];
afterEach(() => homes.splice(0).forEach((h) => rmSync(h, { recursive: true, force: true })));
const temp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'lock2-'));
  homes.push(d);
  return d;
};

function client() {
  const home = temp();
  // scene-model 任务 7.8：本文件固定旧 harness 投影引擎（src/harness.ts）的行为；打开自动迁移后它只在内部旧写入模式下可达
  const env = { USERPROFILE: home, HOME: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'), SKILLS_LEGACY_WRITES: '1' };
  const c = createClient({ agent: 'workbuddy', home, env });
  c.mcp.add({ name: 'demo-search', type: 'stdio', command: 'npx' });
  for (const h of ['dev', 'other']) {
    c.harness.add(h, { scene: 'general' });
    c.harness.addMcp(h, 'demo-search');
  }
  c.harness.setModel('dev', 'model-dev');
  c.harness.add('mcp-only', { scene: 'general' });
  c.harness.addMcp('mcp-only', 'demo-search');
  return { c, home, lockPath: c.context.paths.harnessLockFile };
}

describe('读取 schema 1', () => {
  it('MCP 与模型在不同文件：两条记录', () => {
    const path = join(temp(), 'harness.lock');
    writeHarnessLock({ schema: '1', harness: 'dev', mcpFile: 'A', mcpBackup: 'A.bak', managedMcp: ['s'], mcpDigest: 'd1', modelFile: 'B', modelBackup: 'B.bak', model: 'm', modelDigest: 'd2' }, path);
    expect(readProjectionLock(path)).toEqual({
      harness: 'dev',
      scene: undefined,
      projectRoot: undefined,
      targets: [
        { file: 'A', mcp: true, modelSide: false, managed: ['s'], mcpDigest: 'd1', backup: 'A.bak', scene: 'dev' },
        { file: 'B', mcp: false, modelSide: true, managed: [], model: 'm', modelDigest: 'd2', backup: 'B.bak', scene: 'dev' },
      ],
    });
  });

  it('MCP 与模型在同一文件：合为一条', () => {
    const path = join(temp(), 'harness.lock');
    writeHarnessLock({ schema: '1', harness: 'dev', mcpFile: 'C', mcpBackup: 'C.bak1', managedMcp: ['s'], modelFile: 'C', modelBackup: 'C.bak2', model: 'm' }, path);
    const p = readProjectionLock(path)!;
    expect(p.targets).toHaveLength(1);
    expect(p.targets[0]).toMatchObject({ file: 'C', mcp: true, modelSide: true, managed: ['s'], model: 'm', backup: 'C.bak1' });
  });

  it('readHarnessLock 对 schema 1 的结果与改动前相同', () => {
    const path = join(temp(), 'harness.lock');
    const lock = { schema: '1', harness: 'h', managedMcp: ['x'], mcpFile: 'F', modelFile: 'G', model: 'm' };
    writeHarnessLock(lock, path);
    expect(readHarnessLock(path)).toMatchObject(lock);
  });
});

describe('schema 2 读写', () => {
  const sample = (): ProjectionLock => ({
    harness: 'work',
    targets: [
      { file: 'C:\\u\\.codex\\config.toml', mcp: true, modelSide: true, managed: ['search', 'a"b'], mcpDigest: 'd', model: 'm', modelDigest: 'e', backup: 'C:\\u\\x.bak', scene: 'work' },
      { file: 'D:/p/.mcp.json', mcp: true, modelSide: false, managed: [], scene: 'review' },
    ],
  });

  it('往返', () => {
    const path = join(temp(), 'harness.lock');
    writeProjectionLock(sample(), path);
    expect(readProjectionLock(path)).toEqual({ ...sample(), scene: undefined, projectRoot: undefined });
    const doc = parse(readFileSync(path, 'utf8')) as Record<string, any>;
    expect(doc.schema).toBe('2');
    expect(doc.harness).toBe('work'); // 旧读取方仍能看到名字
    expect(doc.targets[0].kind).toBe('mcp+model');
  });

  it('旧形状：各取最近的一条，备份只取最近一次投影者自己的目标', () => {
    const legacy = legacyHarnessLock(sample());
    expect(legacy).toMatchObject({ harness: 'work', mcpFile: 'C:\\u\\.codex\\config.toml', mcpBackup: 'C:\\u\\x.bak', managedMcp: ['search', 'a"b'], model: 'm' });
    const switched = legacyHarnessLock({ ...sample(), harness: 'review' });
    expect(switched.mcpBackup).toBeUndefined();
    expect(switched.modelBackup).toBeUndefined();
  });

  it('全部目标的备份都被列出（保留清理用）', () => {
    const p = sample();
    p.targets[1].backup = 'other.bak';
    expect(projectionBackups(p)).toEqual(['C:\\u\\x.bak', 'other.bak']);
  });

  it('损坏时抛 LOCK_CORRUPT', () => {
    const path = join(temp(), 'harness.lock');
    writeFileSync(path, 'schema = "2"\ntargets = [\n');
    expect(() => readProjectionLock(path)).toThrow(expect.objectContaining({ code: 'LOCK_CORRUPT' }));
  });
});

describe('投影按目标文件更新记录', () => {
  it('投影后写 schema 2，harness 与目标的投影者同值', () => {
    const { c, lockPath } = client();
    c.harness.use('dev', { dryRun: false });
    const doc = parse(readFileSync(lockPath, 'utf8')) as Record<string, any>;
    expect(doc.schema).toBe('2');
    expect(doc.harness).toBe('dev');
    expect(doc.targets.map((t: any) => t.scene)).toEqual(['dev', 'dev']);
  });

  it('同一投影者连续投影保留最早备份；目标文件不存在时清空；换投影者重新记录', () => {
    const { c, home, lockPath } = client();
    const mcpFile = join(home, '.workbuddy', '.mcp.json');
    mkdirSync(join(home, '.workbuddy'), { recursive: true });
    writeFileSync(mcpFile, JSON.stringify({ mcpServers: { hand: { command: 'x' } } }));
    c.harness.use('dev', { dryRun: false });
    const first = readProjectionLock(lockPath)!.targets.find((t) => t.file === mcpFile)!.backup;
    expect(first).toBeTruthy();
    c.harness.use('dev', { dryRun: false });
    expect(readProjectionLock(lockPath)!.targets.find((t) => t.file === mcpFile)!.backup).toBe(first);
    c.harness.use('other', { dryRun: false });
    const switched = readProjectionLock(lockPath)!.targets.find((t) => t.file === mcpFile)!;
    expect(switched.scene).toBe('other');
    expect(switched.backup).not.toBe(first);
    rmSync(mcpFile);
    c.harness.use('other', { dryRun: false });
    expect(readProjectionLock(lockPath)!.targets.find((t) => t.file === mcpFile)!.backup).toBeUndefined();
  });

  it('本次没有投影的目标文件保留原有记录', () => {
    const { c, lockPath } = client();
    c.harness.use('dev', { dryRun: false }); // MCP 与模型
    const before = readProjectionLock(lockPath)!.targets.find((t) => t.modelSide)!;
    c.harness.use('mcp-only', { dryRun: false }); // 只有 MCP
    const after = readProjectionLock(lockPath)!;
    expect(after.harness).toBe('mcp-only');
    expect(after.targets.find((t) => t.modelSide)).toEqual(before);
  });

  it('删除受管条目只依据该文件自己的记录：另一个文件里同名的手写条目不被删除', () => {
    const { c, home, lockPath } = client();
    const projectFile = join(home, 'proj', '.mcp.json');
    const userFile = join(home, '.workbuddy', '.mcp.json');
    writeProjectionLock({ harness: 'old', targets: [{ file: projectFile, mcp: true, modelSide: false, managed: ['hand'], scene: 'old' }] }, lockPath);
    mkdirSync(join(home, '.workbuddy'), { recursive: true });
    writeFileSync(userFile, JSON.stringify({ mcpServers: { hand: { command: 'mine' } } }));
    const r = projectMcp({
      name: 'dev',
      definitions: { 'demo-search': { name: 'demo-search', type: 'stdio', command: 'npx' } },
      enabled: ['demo-search'],
      profile: c.context.profile,
      target: userFile,
      lockPath,
      dryRun: false,
    });
    expect(r.errors).toEqual([]);
    const servers = JSON.parse(readFileSync(userFile, 'utf8')).mcpServers;
    expect(servers.hand).toEqual({ command: 'mine' });
    const lock = readProjectionLock(lockPath)!;
    expect(lock.targets.map((t) => t.file)).toEqual([userFile, projectFile]);
    expect(existsSync(projectFile)).toBe(false);
  });
});

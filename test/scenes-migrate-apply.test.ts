// scene-model 任务 3.3：迁移写入、提交点与崩溃恢复（design D3“写入”）。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readProjectionLock } from '../src/lock.js';
import { buildContext } from '../src/sdk/context.js';
import { readAgentConfig } from '../src/scenes/agent-config.js';
import { applyMigration, needsMigration, realFs, recoverMigration, StaleMigrationInput } from '../src/scenes/migrate-apply.js';
import type { FsOps } from '../src/scenes/migrate-apply.js';
import { collectMigrationInput, prepareMigration } from '../src/scenes/migrate.js';
import type { MigrationInput, MigrationPlan } from '../src/scenes/migrate.js';
import { readWorkbench, workbenchPath } from '../src/scenes/workbench.js';
import { buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';
import type { FixtureName } from './fixtures/scene-legacy/build.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const worker = join(__dirname, 'fixtures', 'migration-worker.ts');

// 配置目录（~/.config）下的全部文件与内容；视图、注册表、投影文件不在迁移范围内，另行核对未变。
function tree(home: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(home, p).replace(/\\/g, '/')] = readFileSync(p, 'base64');
    }
  };
  walk(join(home, '.config'));
  return out;
}

function setup(name: FixtureName): { home: string; input: MigrationInput; plan: MigrationPlan } {
  const home = mkdtempSync(join(tmpdir(), 'ma-'));
  dirs.push(home);
  buildFixture(name, home);
  return { home, ...prepare(home) };
}

function prepare(home: string): { input: MigrationInput; plan: MigrationPlan } {
  const input = collectMigrationInput({ home, env: sandboxEnv(home), platform: process.platform });
  const plan = prepareMigration(input);
  if ('blocked' in plan) throw new Error(JSON.stringify(plan.reasons));
  return { input, plan };
}

const cfgFile = (home: string, agent: string) => buildContext({ agent, home, env: sandboxEnv(home) }).paths.configFile;
const lockFile = (home: string, agent: string) => buildContext({ agent, home, env: sandboxEnv(home) }).paths.harnessLockFile;
const NOW = new Date('2026-12-13T08:09:10.123Z');
const STAMP = '2026-12-13T08-09-10-123Z';

describe('迁移写入：拿锁后输入已变化', () => {
  it('锁外采集之后别的进程改了配置：抛 StaleMigrationInput，零写入；输入未变时照常写', () => {
    const { home, input, plan } = setup('multi-diff');
    const before = tree(home);
    // 模拟别的进程在计算之后改了配置
    const cfg = cfgFile(home, 'claude-code');
    const orig = readFileSync(cfg, 'utf8');
    writeFileSync(cfg, `${orig}\n[scenes.added-later]\nglobal = []\n`);
    const changed = tree(home);
    const recollect = () => collectMigrationInput({ home, env: sandboxEnv(home), platform: process.platform });
    expect(() => applyMigration({ home, input, plan, recollect })).toThrow(StaleMigrationInput);
    expect(tree(home)).toEqual(changed);
    expect(changed).not.toEqual(before);
    // 重新采集、重新计划后可以写
    const again = prepare(home);
    applyMigration({ home, input: again.input, plan: again.plan, recollect });
    expect(existsSync(workbenchPath(home))).toBe(true);
  });
});

describe('崩溃恢复：备份完整性（审查意见 3）', () => {
  const setupLog = (withBackup: boolean) => {
    const home = mkdtempSync(join(tmpdir(), 'mr-'));
    dirs.push(home);
    const dir = join(home, '.config', 'skills');
    mkdirSync(dir, { recursive: true });
    const cfg = join(dir, 'config.toml');
    const backup = `${cfg}.pre-scene-model.X`;
    writeFileSync(cfg, 'ORIGINAL-OR-MIGRATED');
    if (withBackup) writeFileSync(backup, 'BACKUP');
    else writeFileSync(`${backup}.part`, 'TRUN');
    const wb = workbenchPath(home);
    writeFileSync(join(dir, 'workbench.migration.json'), JSON.stringify({ version: 1, stamp: 'X', workbench: wb, files: [{ path: cfg, backup }] }));
    writeFileSync(`${wb}.pending`, 'x');
    return { home, cfg, backup };
  };

  it('只有半截的 .part 备份：不用它覆盖原文件', () => {
    const { home, cfg } = setupLog(false);
    expect(recoverMigration(home)).toBe('restored');
    expect(readFileSync(cfg, 'utf8')).toBe('ORIGINAL-OR-MIGRATED');
  });

  it('完整备份：用它复原', () => {
    const { home, cfg } = setupLog(true);
    expect(recoverMigration(home)).toBe('restored');
    expect(readFileSync(cfg, 'utf8')).toBe('BACKUP');
  });

  it('复原写入失败：保留备份与日志，下次再试', () => {
    const { home, cfg, backup } = setupLog(true);
    const failing: FsOps = { ...realFs, writeFile: (p, d) => { if (p === cfg) throw new Error('EBUSY'); realFs.writeFile(p, d); } };
    recoverMigration(home, failing);
    expect(existsSync(backup)).toBe(true);
    expect(existsSync(join(home, '.config', 'skills', 'workbench.migration.json'))).toBe(true);
    expect(recoverMigration(home)).toBe('restored');
    expect(readFileSync(cfg, 'utf8')).toBe('BACKUP');
  });
});

describe('迁移写入', () => {
  it('写出共享文件与 schema 2 配置；改写前的文件备份为 *.pre-scene-model.<时间戳>；不留 pending 与日志', () => {
    const { home, input, plan } = setup('multi-diff');
    const before = tree(home);
    applyMigration({ home, input, plan, now: NOW });
    expect(readWorkbench(workbenchPath(home))).toEqual(plan.workbench);
    for (const a of ['workbuddy', 'claude-code', 'codex']) {
      const f = cfgFile(home, a);
      expect(readAgentConfig(f)).toEqual({ kind: 'v2', config: plan.agents.find((x) => x.agent === a)!.config });
      const rel = relative(home, f).replace(/\\/g, '/');
      expect(readFileSync(`${f}.pre-scene-model.${STAMP}`, 'base64')).toBe(before[rel]);
    }
    expect(existsSync(`${workbenchPath(home)}.pending`)).toBe(false);
    expect(existsSync(join(dirname(workbenchPath(home)), 'workbench.migration.json'))).toBe(false);
    expect(existsSync(join(dirname(workbenchPath(home)), 'workbench.lock'))).toBe(false);
  });

  it('harness 改名：投影记录备份后改写为新名，目标记录的投影者随之改', () => {
    const { home, input, plan } = setup('harness');
    const original = readFileSync(lockFile(home, 'claude-code'), 'base64');
    applyMigration({ home, input, plan, now: NOW });
    expect(readFileSync(`${lockFile(home, 'claude-code')}.pre-scene-model.${STAMP}`, 'base64')).toBe(original);
    const lock = readProjectionLock(lockFile(home, 'claude-code'))!;
    expect(lock.harness).toBe('dev-harness');
    expect(lock.targets.every((t) => t.scene === 'dev-harness')).toBe(true);
  });

  it('未配置的 Agent：新建配置，不产生备份', () => {
    const { home, input, plan } = setup('unconfigured');
    applyMigration({ home, input, plan, now: NOW });
    expect(readAgentConfig(cfgFile(home, 'claude-code')).kind).toBe('v2');
    expect(existsSync(`${cfgFile(home, 'claude-code')}.pre-scene-model.${STAMP}`)).toBe(false);
  });

  it('核对不通过的计划：不写任何文件（MIGRATION_BLOCKED）', () => {
    const { home, input, plan } = setup('basic');
    const before = tree(home);
    plan.workbench.scenes.general.skills = [];
    expect(() => applyMigration({ home, input, plan, now: NOW })).toThrow(expect.objectContaining({ code: 'MIGRATION_BLOCKED' }));
    expect(tree(home)).toEqual(before);
  });

  it('二次运行不迁移；新检测到的 Agent 增量纳入，已有共享文件先备份', () => {
    const { home, input, plan } = setup('basic');
    expect(needsMigration(input)).toBe(true);
    applyMigration({ home, input, plan, now: NOW });
    const again = collectMigrationInput({ home, env: sandboxEnv(home), platform: process.platform });
    expect(needsMigration(again)).toBe(false);

    const shared = readFileSync(workbenchPath(home), 'base64');
    mkdirSync(join(home, '.codex'), { recursive: true }); // 检测到 codex
    const next = prepare(home);
    expect(needsMigration(next.input)).toBe(true);
    const later = new Date('2026-12-13T09:00:00.000Z');
    applyMigration({ home, ...next, now: later });
    expect(readFileSync(`${workbenchPath(home)}.pre-scene-model.2026-12-13T09-00-00-000Z`, 'base64')).toBe(shared);
    expect(readWorkbench(workbenchPath(home))!.migratedFrom).toEqual(['workbuddy', 'codex']);
    expect(readAgentConfig(cfgFile(home, 'codex')).kind).toBe('v2');
  });

  it('没有旧配置的新用户：只写出只有 general 的共享文件', () => {
    const home = mkdtempSync(join(tmpdir(), 'ma-'));
    dirs.push(home);
    const { input, plan } = prepare(home);
    expect(needsMigration(input)).toBe(true);
    applyMigration({ home, input, plan, now: NOW });
    expect(Object.keys(readWorkbench(workbenchPath(home))!.scenes)).toEqual(['general']);
    expect(needsMigration(prepare(home).input)).toBe(false);
  });
});

describe('失败与崩溃时复原', () => {
  function countOps(run: (fs: FsOps) => void): number {
    let n = 0;
    const counting: FsOps = {
      ...realFs,
      writeFile: (p, d) => (n++, realFs.writeFile(p, d)),
      copyFile: (a, b) => (n++, realFs.copyFile(a, b)),
      rename: (a, b) => (n++, realFs.rename(a, b)),
      rm: (p) => (n++, realFs.rm(p)),
    };
    run(counting);
    return n;
  }

  it('第 N 次文件操作抛错（N 遍历到提交为止）：报 MIGRATION_FAILED，配置目录逐字节回到迁移前', () => {
    const probe = setup('harness');
    const total = countOps((fs) => applyMigration({ home: probe.home, input: probe.input, plan: probe.plan, now: NOW, fs }));
    expect(total).toBeGreaterThan(4);
    for (let failAt = 1; failAt <= total - 1; failAt++) {
      const { home, input, plan } = setup('harness');
      const before = tree(home);
      let n = 0;
      const boom = (): void => {
        if (++n === failAt) throw new Error(`注入的失败 #${failAt}`);
      };
      const failing: FsOps = {
        ...realFs,
        writeFile: (p, d) => (boom(), realFs.writeFile(p, d)),
        copyFile: (a, b) => (boom(), realFs.copyFile(a, b)),
        rename: (a, b) => (boom(), realFs.rename(a, b)),
        rm: (p) => (boom(), realFs.rm(p)),
      };
      let err: unknown;
      try {
        applyMigration({ home, input, plan, now: NOW, fs: failing });
      } catch (e) {
        err = e;
      }
      expect(err, `failAt=${failAt}`).toMatchObject({ code: 'MIGRATION_FAILED' });
      expect(tree(home), `failAt=${failAt}`).toEqual(before);
    }
  });

  it('提交前进程退出：下次启动时按日志复原', async () => {
    const { home } = setup('harness');
    const before = tree(home);
    const code = await new Promise<number | null>((resolve) => {
      const child = spawn(process.execPath, ['--import', 'tsx', worker, 'abort', home], { stdio: 'inherit', env: {} });
      child.on('exit', resolve);
    });
    expect(code).toBe(3);
    expect(existsSync(`${workbenchPath(home)}.pending`)).toBe(true);
    expect(recoverMigration(home)).toBe('restored');
    expect(tree(home)).toEqual(before);
    expect(recoverMigration(home)).toBe('none');
  }, 30000);

  it('持锁期间另一进程等待，锁释放后迁移完成', async () => {
    const { home, input, plan } = setup('basic');
    const ready = join(home, 'ready');
    const child = spawn(process.execPath, ['--import', 'tsx', worker, 'hold', home, '1500', ready], { stdio: 'inherit', env: {} });
    const exited = new Promise((resolve) => child.on('exit', resolve));
    const deadline = Date.now() + 20000;
    while (!existsSync(ready)) {
      if (Date.now() > deadline) throw new Error('子进程未拿到锁');
      await new Promise((r) => setTimeout(r, 20));
    }
    const start = Date.now();
    applyMigration({ home, input, plan, now: NOW });
    expect(Date.now() - start).toBeGreaterThan(500);
    expect(readAgentConfig(cfgFile(home, 'workbuddy')).kind).toBe('v2');
    await exited;
  }, 30000);
});

// registry-foundation C6 任务 7.3：每个目标保留最近 20 份备份（规格 backup-restore“每个目标保留最近 20 份备份”“保留上限不删除仍在使用的备份”）。
import { buildFixture as sceneFixture, sandboxEnv as sceneEnv } from './fixtures/scene-legacy/build.js';
import { buildContext as sceneContext } from '../src/sdk/context.js';
import { readProjectionLock as sceneReadLock, writeProjectionLock as sceneWriteLock } from '../src/lock.js';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KEEP_BACKUPS, pruneBackups } from '../src/backups/retention.js';
import { readHarnessLock, writeHarnessLock } from '../src/lock.js';
import { createClient } from '../src/sdk/index.js';
import { cliAsync, makeCwd } from './_cli.js';
import { skillMd } from './_zip.js';

let base: string;
let home: string;
let cwd: string;
let registry: string;
let view: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sr-retain-'));
  home = join(base, 'home');
  cwd = makeCwd(base);
  registry = join(home, '.skills-registry');
  view = join(home, '.claude', 'skills');
  const dir = join(registry, 'demo', '1.0.0');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), skillMd('demo'));
  writeFileSync(join(dir, 'data.txt'), 'keep me');
  const c = client();
  c.settings.set({ mode: 'strict', link: 'copy' });
  c.scene.add('demo');
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const client = () => createClient({ agent: 'claude-code', home, env: {} });
// 2020-01-01 起每份相隔 1 分钟，都比本次命令产生的备份旧
const stamp = (i: number): string => new Date(Date.UTC(2020, 0, 1, 0, i)).toISOString().replace(/[:.]/g, '-');
function plantViews(n: number, from = 0): string[] {
  return Array.from({ length: n }, (_, i) => {
    const p = `${view}.bak.${stamp(from + i)}`;
    mkdirSync(join(p, 'demo'), { recursive: true });
    writeFileSync(join(p, 'demo', 'SKILL.md'), `old ${from + i}`);
    return p;
  });
}
const viewBackups = (): string[] => readdirSync(dirname(view)).filter((n) => n.startsWith('skills.bak.')).sort();
const tick = (): void => {
  const t = Date.now();
  while (Date.now() === t) {
    /* 等到下一毫秒 */
  }
};

describe('每个目标保留最近 20 份备份', () => {
  it('上限为 20', () => {
    expect(KEEP_BACKUPS).toBe(20);
  });

  it('已有 20 份，又一次同步产生第 21 份：最旧的一份被删除，剩余 20 份', () => {
    const planted = plantViews(20);
    const before = viewBackups();
    expect(before).toHaveLength(20); // 订阅时的第一次同步视图还不存在，没有备份
    client().sync.run({});
    const after = viewBackups();
    expect(after).toHaveLength(20);
    expect(existsSync(planted[0])).toBe(false);
    expect(after).toContain(basename(planted[1]));
  });

  it('不同目标分开计数：别的 Agent 的视图备份不受影响', () => {
    const codexView = join(home, '.codex', 'skills');
    for (let i = 0; i < 3; i++) mkdirSync(`${codexView}.bak.${stamp(i)}`, { recursive: true });
    plantViews(25);
    client().sync.run({});
    expect(readdirSync(join(home, '.codex')).filter((n) => n.startsWith('skills.bak.'))).toHaveLength(3);
    expect(viewBackups()).toHaveLength(20);
  });

  it('只删除完全符合命名规则、时间戳可解析的条目', () => {
    plantViews(25);
    for (const odd of ['skills.bak.latest', `skills.bak.${stamp(0)}.keep`]) mkdirSync(join(dirname(view), odd));
    client().sync.run({});
    expect(existsSync(join(dirname(view), 'skills.bak.latest'))).toBe(true);
    expect(existsSync(join(dirname(view), `skills.bak.${stamp(0)}.keep`))).toBe(true);
  });

  it('旧备份里的 junction：备份被删除，注册表版本目录完整保留', () => {
    const [oldest] = plantViews(1);
    rmSync(join(oldest, 'demo'), { recursive: true });
    symlinkSync(join(registry, 'demo', '1.0.0'), join(oldest, 'demo'), process.platform === 'win32' ? 'junction' : 'dir');
    plantViews(20, 1);
    client().sync.run({});
    expect(existsSync(oldest)).toBe(false);
    expect(readdirSync(join(registry, 'demo', '1.0.0')).sort()).toEqual(['SKILL.md', 'data.txt']);
    expect(readFileSync(join(registry, 'demo', '1.0.0', 'data.txt'), 'utf8')).toBe('keep me');
  });

  it('卸载备份按技能名计数', async () => {
    const root = join(registry, '.backups', 'uninstall');
    for (let i = 0; i < 20; i++) {
      const p = join(root, `demo@0.${i}.0.${stamp(i)}`);
      mkdirSync(join(p, 'content'), { recursive: true });
      writeFileSync(join(p, 'backup.toml'), `schema = "1"\nname = "demo"\nversion = "0.${i}.0"\ndir = "demo/0.${i}.0"\ncreated_at = "x"\n`);
    }
    await cliAsync(['--agent', 'claude-code', 'uninstall', 'demo', '--apply', '--force'], { home, cwd });
    const left = readdirSync(root);
    expect(left).toHaveLength(20);
    expect(left).not.toContain(`demo@0.0.0.${stamp(0)}`);
    expect(left.some((n) => n.startsWith('demo@1.0.0.'))).toBe(true);
  });
});

describe('保留上限不删除仍在使用的备份', () => {
  it('恢复最旧的一份：恢复成功，被恢复的那份没有在本次命令中被删除', () => {
    const planted = plantViews(20);
    const c = client();
    const oldest = c.backups.list().find((b) => b.path === planted[0])!;
    tick();
    const r = c.backups.restore(oldest.id, { apply: true });
    expect(r).toMatchObject({ status: 'ok' });
    expect(readFileSync(join(view, 'demo', 'SKILL.md'), 'utf8')).toBe('old 0');
    expect(existsSync(planted[0])).toBe(true);
    // 受保护的备份不删：被恢复的最旧一份留着，其余最新的 20 份（含恢复前给当前视图做的那份）也都在
    expect(existsSync(planted[1])).toBe(true);
    expect(viewBackups()).toHaveLength(21);
  });

  it('harness.lock 记录的模型备份是最旧的一份，又产生了新的备份：锁引用的备份被保留', () => {
    const c = client();
    c.harness.add('dev', { scene: 'general' });
    c.harness.setModel('dev', 'm1');
    c.harness.use('dev', { dryRun: false });
    const lockPath = c.context.paths.harnessLockFile;
    const lock = readHarnessLock(lockPath)!;
    const file = lock.modelFile!;
    const planted = Array.from({ length: 21 }, (_, i) => {
      const p = `${file}.bak.${stamp(i)}`;
      writeFileSync(p, `{"model":"old ${i}"}`);
      return p;
    });
    writeHarnessLock({ ...lock, modelBackup: planted[0] }, lockPath);
    tick();
    c.harness.use('dev', { dryRun: false }); // 同一 harness：锁里的备份路径保持 planted[0]
    expect(readHarnessLock(lockPath)!.modelBackup).toBe(planted[0]);
    expect(existsSync(planted[0])).toBe(true);
    expect(existsSync(planted[1])).toBe(false);
    const all = readdirSync(dirname(file)).filter((n) => n.startsWith(`${basename(file)}.bak.`));
    expect(all).toHaveLength(21); // 最新的 20 份加锁引用的 1 份
  });

  it('pruneBackups 的 protect 参数：本次命令读取或创建的备份不删', () => {
    const planted = plantViews(30);
    const removed = pruneBackups({ ...client().context }, { protect: [planted[0]] });
    expect(existsSync(planted[0])).toBe(true);
    expect(removed).not.toContain(planted[0]);
    expect(removed).toHaveLength(30 - 20 - 1);
  });
});

// scene-model 任务 5.6：迁移备份不清理；投影记录中任一目标的备份不清理
describe('scene-model：保留清理', () => {
  const stamp = (i: number) => `2026-12-14T01-02-${String(i).padStart(2, '0')}-000Z`;

  it('迁移备份被保留；投影记录中每个目标记录的备份都被保留', () => {
    const home = mkdtempSync(join(tmpdir(), 'br-sm-'));
    try {
      sceneFixture('multi-diff', home);
      const ctx = sceneContext({ agent: 'claude-code', home, env: sceneEnv(home) });
      const userFile = ctx.profile.mcpConfigPaths!.user;
      const modelFile = ctx.profile.modelConfig!.filePath!;
      for (const f of [userFile, modelFile]) {
        mkdirSync(dirname(f), { recursive: true });
        writeFileSync(f, '{}');
        for (let i = 10; i < 40; i++) writeFileSync(`${f}.bak.${stamp(i)}`, '{}');
      }
      const migration = `${ctx.paths.configFile}.pre-scene-model.${stamp(1)}`;
      mkdirSync(dirname(migration), { recursive: true });
      writeFileSync(migration, 'old');
      // 两个目标各自记录最早的一份备份
      sceneWriteLock(
        {
          harness: 'work',
          targets: [
            { file: userFile, mcp: true, modelSide: false, managed: ['s'], backup: `${userFile}.bak.${stamp(10)}`, scene: 'work' },
            { file: modelFile, mcp: false, modelSide: true, managed: [], model: 'opus', backup: `${modelFile}.bak.${stamp(10)}`, scene: 'work' },
          ],
        },
        ctx.paths.harnessLockFile,
      );
      expect(sceneReadLock(ctx.paths.harnessLockFile)!.targets).toHaveLength(2);
      pruneBackups(ctx);
      expect(existsSync(`${userFile}.bak.${stamp(10)}`)).toBe(true);
      expect(existsSync(`${modelFile}.bak.${stamp(10)}`)).toBe(true);
      expect(existsSync(`${userFile}.bak.${stamp(11)}`)).toBe(false); // 其余超出保留数的被清理
      expect(existsSync(migration)).toBe(true);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});

// registry-foundation C6 任务 7.2：统一的 restore（规格 backup-restore“恢复前预览”“恢复视图与投影”“恢复技能备份”“原有的恢复入口继续可用”）。
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashSkillDir } from '../src/crypto.js';
import { readHarnessLock } from '../src/lock.js';
import { readSources } from '../src/registry/sources.js';
import { createClient } from '../src/sdk/index.js';
import { cli, cliAsync, makeCwd } from './_cli.js';
import { skillMd } from './_zip.js';

let base: string;
let home: string;
let cwd: string;
let registry: string;
let view: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sr-restore-'));
  home = join(base, 'home');
  cwd = makeCwd(base);
  registry = join(home, '.skills-registry');
  view = join(home, '.claude', 'skills');
  const c = client();
  c.settings.set({ mode: 'strict', link: 'copy' });
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const client = () => createClient({ agent: 'claude-code', home, env: {} });
const AGENT = ['--agent', 'claude-code'];
const run = (...args: string[]) => cli([...AGENT, ...args], { home, cwd });
const runJson = (...args: string[]) => JSON.parse(cli([...AGENT, '--json', ...args], { home, cwd }).out);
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
async function installLocal(name: string, version: string, extra = ''): Promise<string> {
  const src = join(base, `src-${name}-${version}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, 'SKILL.md'), skillMd(name, version) + extra);
  writeFileSync(join(src, 'notes.md'), `notes ${extra}`);
  const r = await cliAsync([...AGENT, 'install', src, '--apply'], { home, cwd });
  expect(r.code).toBe(0);
  return src;
}
// 让下一份备份的时间戳不同（备份名精确到毫秒）
const tick = (): void => {
  const t = Date.now();
  while (Date.now() === t) {
    /* 等到下一毫秒 */
  }
};
function harnessWithBackups() {
  const c = client();
  c.mcp.add({ name: 'search', type: 'stdio', command: 'npx', args: [] });
  c.harness.add('dev', { scene: 'general' });
  c.harness.addMcp('dev', 'search');
  c.harness.setModel('dev', 'm1');
  c.harness.use('dev', { dryRun: false });
  const lock = readHarnessLock(c.context.paths.harnessLockFile)!;
  writeFileSync(lock.mcpFile!, JSON.stringify({ mcpServers: { mine: { command: 'x' } } }));
  tick();
  c.harness.use('dev', { dryRun: false }); // 这次投影前的内容进入备份
  return { c, lock: readHarnessLock(c.context.paths.harnessLockFile)! };
}

describe('列出', () => {
  it('backups.list 带序号与 ID；命令行 restore 不带参数时列出', async () => {
    const { lock } = harnessWithBackups();
    const list = client().backups.list();
    expect(list.map((b) => b.index)).toEqual(list.map((_, i) => i + 1));
    expect(list.some((b) => b.kind === 'mcp' && b.restoreTo === lock.mcpFile)).toBe(true);
    const out = run('restore').out;
    for (const b of list) expect(out).toContain(`${b.index}. ${b.id}`);
    expect(out).toContain('预览: skills restore <序号或 ID>');
    expect(runJson('restore').data).toEqual({ status: 'list', backups: JSON.parse(JSON.stringify(list)) });
  });

  it('没有备份', () => {
    expect(run('restore').out).toContain('没有找到备份');
  });
});

describe('恢复前预览', () => {
  it('序号与 ID 都可用；预览零写入且总是显示 ID', () => {
    harnessWithBackups();
    const list = client().backups.list();
    const mcp = list.find((b) => b.kind === 'mcp')!;
    const before = snapshot(base);
    const byIndex = client().backups.restore(String(mcp.index), { apply: false });
    const byId = client().backups.restore(mcp.id, { apply: false });
    expect(byIndex).toEqual(byId);
    expect(byId).toMatchObject({ status: 'preview', backup: { id: mcp.id }, target: mcp.restoreTo, targetExists: true });
    const out = run('restore', String(mcp.index)).out;
    expect(out).toContain(mcp.id);
    expect(out).toContain(`将覆盖 ${mcp.restoreTo}`);
    expect(out).toContain(`skills restore ${mcp.id} --apply`);
    expect(snapshot(base)).toEqual(before);
  });

  it('编号不存在：业务失败，不抛出，退出码 0', () => {
    expect(client().backups.restore('view:不存在:2020-01-01T00-00-00-000Z', { apply: false })).toEqual({
      status: 'not-found',
      ref: 'view:不存在:2020-01-01T00-00-00-000Z',
    });
    expect(client().backups.restore('99', { apply: true })).toMatchObject({ status: 'not-found' });
    const r = run('restore', 'view:不存在:2020-01-01T00-00-00-000Z');
    expect(r.code).toBe(0);
    expect(r.err).toContain('备份不存在: view:不存在:2020-01-01T00-00-00-000Z');
    expect(runJson('restore', 'nope').data).toMatchObject({ status: 'not-found' });
  });

  it('视图备份的预览列出将被覆盖的视图条目', async () => {
    await installLocal('demo', '1.0.0');
    const c = client();
    c.scene.add('demo');
    tick();
    c.sync.run({}); // 视图备份
    const b = c.backups.list().find((x) => x.kind === 'view')!;
    const r = c.backups.restore(b.id, { apply: false });
    expect(r).toMatchObject({ status: 'preview', target: view, current: ['demo'], incoming: ['demo'] });
  });
});

describe('恢复视图与投影', () => {
  it('恢复 MCP 投影：目标文件与备份相同，恢复前的内容在新的一份备份里', () => {
    const { lock } = harnessWithBackups();
    const b = client().backups.list().find((x) => x.kind === 'mcp')!;
    const backupText = readFileSync(b.path, 'utf8');
    const currentText = readFileSync(lock.mcpFile!, 'utf8');
    tick();
    const r = client().backups.restore(b.id, { apply: true });
    expect(r).toMatchObject({ status: 'ok', backup: { id: b.id } });
    expect(readFileSync(lock.mcpFile!, 'utf8')).toBe(backupText);
    if (r.status !== 'ok') return;
    expect(r.saved).toBeDefined();
    expect(readFileSync(r.saved!, 'utf8')).toBe(currentText);
    expect(client().backups.list().some((x) => x.path === r.saved)).toBe(true);
  });

  it('恢复模型投影', () => {
    const { lock } = harnessWithBackups();
    const b = client().backups.list().find((x) => x.kind === 'model')!;
    const text = readFileSync(b.path, 'utf8');
    tick();
    expect(client().backups.restore(b.id, { apply: true })).toMatchObject({ status: 'ok' });
    expect(readFileSync(lock.modelFile!, 'utf8')).toBe(text);
  });

  it('恢复视图：走 restoreView，恢复前先备份当前视图', async () => {
    await installLocal('demo', '1.0.0');
    const c = client();
    c.scene.add('demo');
    tick();
    c.sync.run({});
    const b = c.backups.list().find((x) => x.kind === 'view')!;
    writeFileSync(join(view, 'demo', 'SKILL.md'), 'edited');
    tick();
    const r = c.backups.restore(b.id, { apply: true });
    expect(r).toMatchObject({ status: 'ok' });
    expect(readFileSync(join(view, 'demo', 'SKILL.md'), 'utf8')).toBe(skillMd('demo', '1.0.0'));
    if (r.status !== 'ok') return;
    expect(readFileSync(join(r.saved!, 'demo', 'SKILL.md'), 'utf8')).toBe('edited');
    expect(r.lines.some((l) => l.includes('已恢复视图'))).toBe(true);
  });

  it('sync --restore、harness restore 与新入口的结果一致', async () => {
    await installLocal('demo', '1.0.0');
    const c = client();
    c.scene.add('demo');
    tick();
    c.sync.run({});
    const vb = c.backups.list().find((x) => x.kind === 'view')!;
    writeFileSync(join(view, 'demo', 'SKILL.md'), 'edited');
    run('sync', '--restore', vb.path);
    const viaSync = snapshot(view);
    writeFileSync(join(view, 'demo', 'SKILL.md'), 'edited');
    tick();
    c.backups.restore(vb.id, { apply: true });
    expect(snapshot(view)).toEqual(viaSync);

    const { lock } = harnessWithBackups();
    run('harness', 'restore', 'dev');
    const viaHarness = [readFileSync(lock.mcpFile!, 'utf8'), readFileSync(lock.modelFile!, 'utf8')];
    c.harness.use('dev', { dryRun: false });
    const list = c.backups.list();
    for (const [kind, file] of [['mcp', lock.mcpBackup], ['model', lock.modelBackup]] as const) {
      tick();
      c.backups.restore(list.find((x) => x.kind === kind && x.path === file)!.id, { apply: true });
    }
    expect([readFileSync(lock.mcpFile!, 'utf8'), readFileSync(lock.modelFile!, 'utf8')]).toEqual(viaHarness);
  });
});

describe('恢复技能备份', () => {
  it('卸载后恢复：版本目录回到原位，哈希与卸载前相同，来源记录恢复，不带入元数据文件', async () => {
    const src = await installLocal('demo', '1.0.0');
    const dir = join(registry, 'demo', '1.0.0');
    const hash = hashSkillDir(dir);
    const record = readSources(registry).find((r) => r.name === 'demo');
    await cliAsync([...AGENT, 'uninstall', 'demo', '--apply'], { home, cwd });
    expect(existsSync(dir)).toBe(false);
    const b = client().backups.list().find((x) => x.kind === 'uninstall')!;
    expect(b).toMatchObject({ name: 'demo', version: '1.0.0', restoreTo: dir });

    const out = run('restore', b.id, '--apply');
    expect(out.out).toContain(`已恢复 demo@1.0.0 -> ${dir}`);
    expect(hashSkillDir(dir)).toBe(hash);
    expect(readdirSync(dir).sort()).toEqual(['SKILL.md', 'notes.md']);
    expect(readSources(registry).find((r) => r.name === 'demo')).toEqual(record);
    expect(record?.location).toBe(src);
    expect(existsSync(b.path)).toBe(false); // 内容已移回，备份目录不再保留
    expect(client().backups.list().some((x) => x.id === b.id)).toBe(false);
  });

  it('没有来源记录的版本：恢复后仍没有记录', async () => {
    const dir = join(registry, 'old', '1.0.0');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), skillMd('old'));
    await cliAsync([...AGENT, 'uninstall', 'old', '--apply'], { home, cwd });
    const b = client().backups.list().find((x) => x.kind === 'uninstall')!;
    expect(client().backups.restore(b.id, { apply: true })).toMatchObject({ status: 'ok' });
    expect(existsSync(join(dir, 'SKILL.md'))).toBe(true);
    expect(readSources(registry).some((r) => r.name === 'old')).toBe(false);
  });

  it('原位置已存在：拒绝恢复，注册表不变', async () => {
    await installLocal('demo', '1.0.0');
    await cliAsync([...AGENT, 'uninstall', 'demo', '--apply'], { home, cwd });
    await installLocal('demo', '1.0.0', 'reinstalled');
    const b = client().backups.list().find((x) => x.kind === 'uninstall')!;
    const before = snapshot(registry);
    const r = client().backups.restore(b.id, { apply: true });
    expect(r).toMatchObject({ status: 'conflict', target: join(registry, 'demo', '1.0.0') });
    expect(snapshot(registry)).toEqual(before);
    expect(run('restore', b.id, '--apply').err).toContain('已存在');
    expect(client().backups.restore(b.id, { apply: false })).toMatchObject({ status: 'preview', targetExists: true });
  });

  it('更新备份：先把当前版本按更新的方式备份，再换入备份的内容', async () => {
    const src = join(base, 'src-up');
    mkdirSync(src);
    writeFileSync(join(src, 'SKILL.md'), skillMd('demo', '1.0.0'));
    await cliAsync([...AGENT, 'install', src, '--apply'], { home, cwd });
    const dir = join(registry, 'demo', '1.0.0');
    const v1 = hashSkillDir(dir);
    const rec1 = readSources(registry).find((r) => r.name === 'demo')!;
    writeFileSync(join(src, 'SKILL.md'), `${skillMd('demo', '1.0.0')}\nchanged\n`);
    tick();
    await cliAsync([...AGENT, 'update', 'demo', '--apply'], { home, cwd });
    const v2 = hashSkillDir(dir);
    expect(v2).not.toBe(v1);
    const rec2 = readSources(registry).find((r) => r.name === 'demo')!;

    const b = client().backups.list().find((x) => x.kind === 'update')!;
    tick();
    const r = client().backups.restore(b.id, { apply: true });
    expect(r).toMatchObject({ status: 'ok' });
    expect(hashSkillDir(dir)).toBe(v1);
    expect(readSources(registry).find((x) => x.name === 'demo')).toEqual(rec1);
    if (r.status !== 'ok') return;
    // 被换出的当前版本进入一份新的更新备份，可以再恢复回来
    const saved = client().backups.list().find((x) => x.kind === 'update' && x.path === r.saved)!;
    expect(saved).toBeDefined();
    tick();
    client().backups.restore(saved.id, { apply: true });
    expect(hashSkillDir(dir)).toBe(v2);
    expect(readSources(registry).find((x) => x.name === 'demo')).toEqual(rec2);
  });
});

describe('doctor --fix 的备份（C5 遗留的核对）', () => {
  it('出现在 restore 列表中，可以恢复回修复前的视图', async () => {
    await installLocal('demo', '1.0.0');
    const c = client();
    c.scene.add('demo');
    writeFileSync(join(view, 'demo', 'SKILL.md'), 'edited by user');
    tick();
    const fixed = c.doctor.fix();
    const backup = fixed.backups[0].backup;
    const entry = c.backups.list().find((b) => b.path === backup);
    expect(entry).toMatchObject({ kind: 'view', target: 'claude-code', restoreTo: view });
    tick();
    c.backups.restore(entry!.id, { apply: true });
    expect(readFileSync(join(view, 'demo', 'SKILL.md'), 'utf8')).toBe('edited by user');
  });
});

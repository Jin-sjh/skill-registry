// registry-foundation C6 任务 7.1：备份扫描与 ID（规格 backup-restore“列出全部备份”）。
import { cli as sceneCli } from './_cli.js';
import { buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';
import { updateWorkbench as sceneUpdateWorkbench, workbenchPath as sceneWorkbenchPath } from '../src/scenes/store.js';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseStamp, scanBackups } from '../src/backups/scan.js';
import { saveProjectConfig } from '../src/config.js';
import { readHarnessLock } from '../src/lock.js';
import { buildContext } from '../src/sdk/context.js';
import { createClient } from '../src/sdk/index.js';
import { cliAsync, makeCwd } from './_cli.js';
import { skillMd } from './_zip.js';

let base: string;
let home: string;
let cwd: string;
let registry: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sr-bscan-'));
  home = join(base, 'home');
  cwd = makeCwd(base);
  registry = join(home, '.skills-registry');
  plant('demo', '1.0.0');
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

function plant(name: string, version: string): void {
  const dir = join(registry, name, version);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), skillMd(name, version));
}
const ctx = (agent = 'claude-code', projectRoot?: string) => buildContext({ agent, home, projectRoot, env: {} });
const client = (agent = 'claude-code', projectRoot?: string) => createClient({ agent, home, projectRoot, env: {} });
const STAMP = '2025-01-02T03-04-05-006Z';

describe('时间戳', () => {
  it('只认完整的 ISO 形态（冒号与点换成连字符）', () => {
    expect(parseStamp(STAMP)?.toISOString()).toBe('2025-01-02T03:04:05.006Z');
    for (const bad of ['2025-01-02', '2025-01-02T03-04-05-006', '2025-13-02T03-04-05-006Z', '2025-02-30T03-04-05-006Z', `${STAMP}.old`, 'latest', '']) {
      expect(parseStamp(bad), bad).toBeUndefined();
    }
  });
});

describe('列出全部备份', () => {
  it('四类备份都被列出，各有 ID、类型、目标与路径；按时间从新到旧', async () => {
    const c = client();
    c.settings.set({ mode: 'strict', link: 'copy' });
    c.scene.add('demo'); // 同步：第一次时视图不存在，不产生备份
    c.sync.run({}); // 视图备份
    c.mcp.add({ name: 'search', type: 'stdio', command: 'npx', args: [] });
    c.harness.add('dev', { scene: 'general' });
    c.harness.addMcp('dev', 'search');
    c.harness.setModel('dev', 'm1');
    const lockPath = c.context.paths.harnessLockFile;
    c.harness.use('dev', { dryRun: false }); // 目标文件此前不存在：没有备份
    c.harness.setModel('dev', 'm2');
    c.harness.use('dev', { dryRun: false }); // 第二次：MCP 与模型各有一份备份
    plant('gone', '1.0.0');
    await cliAsync(['--agent', 'claude-code', 'uninstall', 'gone', '--apply'], { home, cwd });

    const list = scanBackups(ctx());
    const kinds = new Set(list.map((b) => b.kind));
    expect(kinds).toEqual(new Set(['view', 'mcp', 'model', 'uninstall']));
    for (const b of list) {
      expect(b.id).toBe(`${b.kind}:${b.target}:${b.stamp}`);
      expect(parseStamp(b.stamp)).toBeDefined();
    }
    expect(list.map((b) => b.stamp)).toEqual([...list.map((b) => b.stamp)].sort().reverse());
    const lock = readHarnessLock(lockPath)!;
    expect(list.find((b) => b.kind === 'mcp')).toMatchObject({ target: 'claude-code', restoreTo: lock.mcpFile });
    expect(list.find((b) => b.kind === 'model')).toMatchObject({ target: 'claude-code', restoreTo: lock.modelFile });
    expect(list.find((b) => b.kind === 'view')).toMatchObject({ target: 'claude-code', restoreTo: join(home, '.claude', 'skills') });
    expect(list.find((b) => b.kind === 'uninstall')).toMatchObject({ target: 'gone@1.0.0', name: 'gone', version: '1.0.0', restoreTo: join(registry, 'gone', '1.0.0') });
  });

  it('改动前格式的旧备份同样列出；别的 Agent 与当前项目的视图备份也在内', () => {
    mkdirSync(join(home, '.claude', `skills.bak.${STAMP}`), { recursive: true }); // 没有链接清单的旧格式
    mkdirSync(join(home, '.codex', `skills.bak.${STAMP}`), { recursive: true });
    saveProjectConfig(cwd, { inherit_global: true, scenes: {} });
    mkdirSync(join(cwd, '.claude', `skills.bak.${STAMP}`), { recursive: true });
    const ids = scanBackups(ctx('claude-code', cwd)).map((b) => b.id);
    expect(ids).toEqual(expect.arrayContaining([`view:claude-code:${STAMP}`, `view:codex:${STAMP}`, `view:claude-code@project:${STAMP}`]));
  });

  it('更新备份', () => {
    const dir = join(registry, '.backups', 'update', `demo@1.0.0.${STAMP}`);
    mkdirSync(join(dir, 'content'), { recursive: true });
    writeFileSync(join(dir, 'backup.toml'), 'schema = "1"\nname = "demo"\nversion = "1.0.0"\ndir = "demo/1.0.0"\ncreated_at = "2025-01-02T03:04:05.006Z"\n');
    expect(scanBackups(ctx())).toMatchObject([{ id: `update:demo@1.0.0:${STAMP}`, kind: 'update', name: 'demo', version: '1.0.0', restoreTo: join(registry, 'demo', '1.0.0') }]);
  });

  it('只认完全匹配命名、时间戳可解析的条目', () => {
    const agentDir = join(home, '.claude');
    for (const name of ['skills.bak.latest', 'skills.bak', `skills.bak.${STAMP}.keep`, `other.bak.${STAMP}`, `skills.backup.${STAMP}`]) {
      mkdirSync(join(agentDir, name), { recursive: true });
    }
    writeFileSync(join(agentDir, `skills.bak.2024-01-01T00-00-00-000Z`), 'a file, not a directory');
    const un = join(registry, '.backups', 'uninstall');
    mkdirSync(join(un, `demo@1.0.0.${STAMP}`, 'content'), { recursive: true }); // 没有 backup.toml
    mkdirSync(join(un, 'demo@1.0.0.not-a-stamp', 'content'), { recursive: true });
    mkdirSync(join(un, `noversion.${STAMP}`, 'content'), { recursive: true });
    expect(scanBackups(ctx())).toEqual([]);
  });

  it('没有任何备份、注册表不存在：空列表，不创建任何目录', () => {
    rmSync(registry, { recursive: true });
    expect(scanBackups(ctx())).toEqual([]);
    expect(() => scanBackups(ctx('codex'))).not.toThrow();
  });
});

// registry-foundation 阶段 5 审查：backup.toml 的 dir 用反斜杠或绝对路径跳出注册表时不列出（Windows 上 `..\` 是同一段）。
describe('技能备份的 dir 不能跳出注册表', () => {
  it.each(['..\\..\\evil', 'demo\\..\\..\\evil', 'C:\\evil', 'C:evil', '/abs/evil', 'demo/../../evil'])('dir = %s：不列出', (dir) => {
    const root = join(registry, '.backups', 'uninstall', `demo@1.0.0.${STAMP}`);
    mkdirSync(join(root, 'content'), { recursive: true });
    writeFileSync(join(root, 'backup.toml'), `name = "demo"\nversion = "1.0.0"\ndir = ${JSON.stringify(dir)}\n`);
    expect(scanBackups(ctx()).filter((b) => b.kind === 'uninstall')).toEqual([]);
  });
});

// scene-model 任务 5.6：按目标文件扫描；同一文件只列一次；迁移备份不列出
describe('scene-model：投影文件按路径去重', () => {
  it('codex 的 config.toml 同时承载 MCP 与模型，备份只列一次；迁移备份不列出', () => {
    const home = mkdtempSync(join(tmpdir(), 'bs-sm-'));
    try {
      buildFixture('multi-diff', home);
      const run = (...args: string[]) => sceneCli(args, { home, cwd: home, env: sandboxEnv(home, 'codex') });
      expect(run('migrate', '--apply').code).toBe(0);
      sceneUpdateWorkbench(sceneWorkbenchPath(home), (w) => {
        w.mcp.search = { name: 'search', type: 'stdio', command: 'npx' };
        w.scenes.work.mcp = ['search'];
        w.scenes.work.model = { name: 'o3' };
      });
      mkdirSync(join(home, '.codex'), { recursive: true });
      writeFileSync(join(home, '.codex', 'config.toml'), 'approval_policy = "x"\n');
      writeFileSync(join(home, '.codex', 'config.toml.pre-scene-model.2026-12-14T01-02-03-004Z'), 'old');
      run('use', 'work');
      const list = JSON.parse(run('restore', '--json').out).data.backups as Array<{ path: string; kind: string }>;
      const toml = list.filter((b) => b.path.includes(join('.codex', 'config.toml')));
      expect(toml).toHaveLength(1);
      expect(toml[0].path).toContain('config.toml.bak.');
      expect(list.some((b) => b.path.includes('pre-scene-model'))).toBe(false);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});

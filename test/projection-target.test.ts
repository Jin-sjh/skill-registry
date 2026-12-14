// scene-model 任务 5.1：按目标文件的一次读改写（design D8）。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { AgentProfile } from '../src/adapters/schema.js';
import { readProjectionLock } from '../src/lock.js';
import { planTargets, projectFiles } from '../src/projection/target.js';
import type { MCPDefinition } from '../src/types.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const search: MCPDefinition = { name: 'search', type: 'stdio', command: 'npx', args: ['-y', 'mcp-search'] };
const db: MCPDefinition = { name: 'db', type: 'stdio', command: 'uvx' };

function env(shared = false) {
  const home = mkdtempSync(join(tmpdir(), 'pt-'));
  dirs.push(home);
  const settings = join(home, '.claude', 'settings.json');
  const profile = {
    name: 'claude-code',
    mcpConfigPaths: { user: shared ? settings : join(home, '.claude.json'), project: '.mcp.json' },
    modelConfig: { kind: 'file', shape: 'claude-settings', filePath: settings, path: '.claude/settings.json', field: 'model' },
  } as unknown as AgentProfile;
  const lockPath = join(home, '.config', 'skills', 'harness.lock');
  const root = join(home, 'proj');
  mkdirSync(root, { recursive: true });
  const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
  const write = (f: string, v: unknown) => {
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, JSON.stringify(v));
  };
  const backups = (f: string) => (existsSync(dirname(f)) ? readdirSync(dirname(f)).filter((n) => n.startsWith(`${f.split(/[\\/]/).pop()}.bak.`)) : []);
  const project = (o: { scene: string; scope?: 'global' | 'project'; mcp?: MCPDefinition[]; model?: string; adopt?: boolean; dryRun?: boolean }) =>
    projectFiles({
      requests: planTargets({ profile, scope: o.scope ?? 'global', root, mcp: o.mcp, model: o.model }),
      owner: o.scene,
      lockPath,
      dryRun: Boolean(o.dryRun),
      adopt: o.adopt,
    });
  return { home, profile, lockPath, root, settings, read, write, backups, project };
}

describe('同一文件的 MCP 与模型', () => {
  it('合并为一次读改写：只备份一次，投影记录一条 mcp+model', () => {
    const { settings, write, read, backups, lockPath, project } = env(true);
    write(settings, { theme: 'dark', mcpServers: { mine: { command: 'x' } } });
    const r = project({ scene: 'work', mcp: [search], model: 'opus' });
    expect(r).toHaveLength(1);
    expect(read(settings)).toEqual({ theme: 'dark', mcpServers: { mine: { command: 'x' }, search: { type: 'stdio', command: 'npx', args: ['-y', 'mcp-search'] } }, model: 'opus' });
    expect(backups(settings)).toHaveLength(1);
    const lock = readProjectionLock(lockPath)!;
    expect(lock.targets).toHaveLength(1);
    expect(lock.targets[0]).toMatchObject({ file: settings, mcp: true, modelSide: true, managed: ['search'], model: 'opus', scene: 'work' });
    expect(lock.targets[0].mcpDigest).toMatch(/^sha256:/);
    expect(lock.targets[0].modelDigest).toMatch(/^sha256:/);
  });
});

describe('按文件的受管记录', () => {
  it('全局与项目来回切换：各文件只删自己的受管条目', () => {
    const { home, root, read, project } = env();
    const user = join(home, '.claude.json');
    const proj = join(root, '.mcp.json');
    project({ scene: 'work', mcp: [search] });
    project({ scene: 'review', scope: 'project', mcp: [db] });
    expect(Object.keys(read(user).mcpServers)).toEqual(['search']);
    expect(Object.keys(read(proj).mcpServers)).toEqual(['db']);
    project({ scene: 'general', mcp: [db] });
    expect(Object.keys(read(user).mcpServers)).toEqual(['db']);
    expect(Object.keys(read(proj).mcpServers)).toEqual(['db']);
  });

  it('场景 MCP 为空时移除该文件的受管 server，手写的保留', () => {
    const { home, write, read, project } = env();
    const user = join(home, '.claude.json');
    write(user, { mcpServers: { mine: { command: 'x' } } });
    project({ scene: 'work', mcp: [search] });
    project({ scene: 'general', mcp: [] });
    expect(read(user).mcpServers).toEqual({ mine: { command: 'x' } });
  });

  it('场景没有模型时不改模型字段', () => {
    const { settings, write, read, project } = env();
    write(settings, { model: 'sonnet' });
    project({ scene: 'work', mcp: [search] });
    expect(read(settings)).toEqual({ model: 'sonnet' });
  });

  it('MCP 为空、文件上没有受管条目、也没有模型时什么都不写', () => {
    const { home, lockPath, project } = env();
    expect(project({ scene: 'general', mcp: [] })).toEqual([]);
    expect(existsSync(join(home, '.claude.json'))).toBe(false);
    expect(existsSync(lockPath)).toBe(false);
  });
});

describe('不接管手写条目', () => {
  it('同名的非受管 server 跳过并告警，不覆盖、不记为受管', () => {
    const { home, write, read, lockPath, project } = env();
    const user = join(home, '.claude.json');
    write(user, { mcpServers: { search: { command: 'mine' } } });
    const r = project({ scene: 'work', mcp: [search, db] });
    expect(read(user).mcpServers.search).toEqual({ command: 'mine' });
    expect(read(user).mcpServers.db).toBeDefined();
    expect(r[0].warnings.join('\n')).toContain('search');
    expect(r[0].warnings.join('\n')).toContain('--adopt');
    expect(readProjectionLock(lockPath)!.targets[0].managed).toEqual(['db']);
    project({ scene: 'general', mcp: [] });
    expect(read(user).mcpServers).toEqual({ search: { command: 'mine' } }); // 切走时不删
  });

  it('--adopt 接管：覆盖并记为受管（接管前的内容在备份里）', () => {
    const { home, write, read, backups, lockPath, project } = env();
    const user = join(home, '.claude.json');
    write(user, { mcpServers: { search: { command: 'mine' } } });
    project({ scene: 'work', mcp: [search], adopt: true });
    expect(read(user).mcpServers.search.command).toBe('npx');
    expect(readProjectionLock(lockPath)!.targets[0].managed).toEqual(['search']);
    expect(backups(user)).toHaveLength(1);
  });
});

describe('安全', () => {
  it('目标文件无法解析时报错且不覆盖', () => {
    const { home, project } = env();
    const user = join(home, '.claude.json');
    mkdirSync(home, { recursive: true });
    writeFileSync(user, '{ broken');
    const r = project({ scene: 'work', mcp: [search] });
    expect(r[0].errors.join('\n')).toContain('无法解析');
    expect(readFileSync(user, 'utf8')).toBe('{ broken');
  });

  it('dry-run 只列动作，不写文件与记录', () => {
    const { home, lockPath, project } = env();
    const r = project({ scene: 'work', mcp: [search], model: 'opus', dryRun: true });
    expect(r.flatMap((x: { actions: string[] }) => x.actions).join('\n')).toContain('[dry-run]');
    expect(existsSync(join(home, '.claude.json'))).toBe(false);
    expect(existsSync(lockPath)).toBe(false);
  });

  it('投影记录损坏时报错，不改目标文件', () => {
    const { home, lockPath, write, read, project } = env();
    const user = join(home, '.claude.json');
    write(user, { mcpServers: {} });
    mkdirSync(dirname(lockPath), { recursive: true });
    writeFileSync(lockPath, 'schema = ');
    const r = project({ scene: 'work', mcp: [search] });
    expect(r[0].errors.join('\n')).toContain('harness lock');
    expect(read(user)).toEqual({ mcpServers: {} });
  });
});

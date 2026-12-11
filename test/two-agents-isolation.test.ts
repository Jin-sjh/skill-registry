// 双上下文隔离（agent-adapter-sdk 任务 3.5，验收 3）：同一进程内为两个 Agent 各建一个上下文，
// 交错调用全部写入路径（配置、registry、视图备份与物化、锁、harness 的 MCP 与模型投影、harness.lock），
// 断言每次操作只改变自己的主目录。只用显式路径的低层模块与 buildContext，不经兼容层。
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultConfig, loadConfig, resolveRegistryDir, saveConfig } from '../src/config.js';
import { projectMcp, projectModel } from '../src/harness.js';
import { readHarnessLock, writeLock } from '../src/lock.js';
import { backupView, materialize } from '../src/materialize.js';
import { ensureRegistry, listSkills } from '../src/registry.js';
import { resolveContext } from '../src/resolver.js';
import { buildContext } from '../src/sdk/context.js';
import type { AgentContext } from '../src/sdk/context.js';

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'two-agents-'));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

// 目录树的内容指纹：相对路径 + 文件内容哈希
function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(dir, p).split('\\').join('/')] = createHash('sha1').update(readFileSync(p)).digest('hex');
    }
  };
  walk(dir);
  return out;
}

function seedRegistry(ctx: AgentContext, skills: string[]): string {
  const cfg = defaultConfig();
  const reg = resolveRegistryDir(ctx.paths, cfg);
  ensureRegistry(reg);
  for (const n of skills) {
    const d = join(reg, n, '1.0.0');
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'SKILL.md'), `---\nname: ${n}\nversion: 1.0.0\n---\n# ${n} for ${ctx.adapter.name}\n`);
  }
  return reg;
}

// 一个 Agent 的完整写入回合
function round(ctx: AgentContext, skill: string, model: string): void {
  const cfg = loadConfig(ctx.paths.configFile);
  cfg.scenes.general.global = [skill];
  cfg.mcp = { search: { name: 'search', type: 'stdio', command: 'npx', args: ['-y', 'mcp-search'] } };
  saveConfig(cfg, ctx.paths.configFile);

  const reg = resolveRegistryDir(ctx.paths, loadConfig(ctx.paths.configFile));
  const context = resolveContext([skill], [], 'lenient', listSkills(reg));
  backupView(ctx.paths.viewDir);
  materialize(context.globalSkills, 'copy', true, false, ctx.paths.viewDir, ctx.paths.skillMarker, ctx.profile.linkStyle);
  writeLock(
    context.globalSkills.map((s) => ({ name: s.name, version: s.version, hash: 'h', scene: 'general', scope: 'global' as const })),
    'general',
    'lenient',
    ctx.paths.lockFile,
    'global',
  );

  const mcpTarget = ctx.profile.mcpConfigPaths?.user ?? join(ctx.home, 'unused.json');
  projectMcp({
    name: 'dev',
    definitions: cfg.mcp,
    enabled: ['search'],
    profile: ctx.profile,
    target: mcpTarget,
    lockPath: ctx.paths.harnessLockFile,
    dryRun: false,
  });
  projectModel({
    name: 'dev',
    model,
    profile: ctx.profile,
    target: ctx.profile.modelConfig?.filePath,
    lockPath: ctx.paths.harnessLockFile,
    dryRun: false,
  });
}

describe('两个 Agent 的上下文互不串扰', () => {
  it('claude-code 与 codex 交错写入，每次只改变自己的主目录', () => {
    const homeA = join(base, 'A');
    const homeB = join(base, 'B');
    mkdirSync(homeA);
    mkdirSync(homeB);
    const a = buildContext({ agent: 'claude-code', home: homeA, env: {} });
    const b = buildContext({ agent: 'codex', home: homeB, env: {} });
    seedRegistry(a, ['alpha', 'beta']);
    seedRegistry(b, ['alpha', 'gamma']);

    const steps: Array<[AgentContext, string, string, string]> = [
      [a, homeA, 'alpha', 'sonnet'],
      [b, homeB, 'gamma', 'gpt'],
      [a, homeA, 'beta', 'opus'],
      [b, homeB, 'alpha', 'gpt-2'],
    ];
    for (const [ctx, home, skill, model] of steps) {
      const other = home === homeA ? homeB : homeA;
      const before = tree(other);
      round(ctx, skill, model);
      expect(tree(other), `${ctx.adapter.name} 的操作改变了另一个 Agent 的目录`).toEqual(before);
    }

    // 各自的结果落在各自的路径
    expect(readdirSync(a.paths.viewDir).filter((e) => !e.includes('.bak'))).toEqual(['beta']);
    expect(readdirSync(b.paths.viewDir).filter((e) => !e.includes('.bak'))).toEqual(['alpha']);
    expect(loadConfig(a.paths.configFile).scenes.general.global).toEqual(['beta']);
    expect(loadConfig(b.paths.configFile).scenes.general.global).toEqual(['alpha']);
    expect(JSON.parse(readFileSync(join(homeA, '.claude', 'settings.json'), 'utf8')).model).toBe('opus');
    expect(Object.keys(JSON.parse(readFileSync(join(homeA, '.claude.json'), 'utf8')).mcpServers)).toEqual(['search']);
    // codex 不配置 MCP / 模型投影：不写任何 codex 配置文件，也不写 harness.lock
    expect(readdirSync(join(homeB, '.codex')).filter((e) => !e.includes('.bak'))).toEqual(['skills']);
    expect(readHarnessLock(b.paths.harnessLockFile)).toBeUndefined();
    expect(readHarnessLock(a.paths.harnessLockFile)?.model).toBe('opus'); // 锁记录最近一次投影的模型（I-003 修复前保留的是首次的 sonnet）
    // 路径确实在各自主目录下
    for (const p of Object.values(a.paths)) if (p.includes('/') || p.includes('\\')) expect(p.startsWith(homeA) || p.startsWith('.')).toBe(true);
    for (const p of Object.values(b.paths)) if (p.includes('/') || p.includes('\\')) expect(p.startsWith(homeB) || p.startsWith('.')).toBe(true);
  });
});

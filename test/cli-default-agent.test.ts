// 命令行的默认 Agent（agent-adapter-sdk 任务 5.2，验收 7）：显式 > 第一个已检测到 > workbuddy，来源可查询；
// 命令行没有“记住的选择”。另含两条输出回归：别名原样显示、无参帮助的默认 Agent 说明。
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cli, makeCwd } from './_cli.js';

let base: string;
let home: string;
let cwd: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'cli-agent-'));
  home = join(base, 'home');
  mkdirSync(home);
  cwd = makeCwd(base);
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

function agentOf(args: string[], env: Record<string, string> = {}) {
  const r = cli([...args, 'list', '--json'], { home, cwd, env });
  expect(r.code).toBe(0);
  return JSON.parse(r.out).agent as { name: string; source: string };
}

describe('命令行默认 Agent', () => {
  it('什么都没有：兜底 workbuddy', () => {
    expect(agentOf([])).toEqual({ name: 'workbuddy', source: 'default' });
  });

  it('只有 .claude：默认 claude-code，来源为已检测到', () => {
    mkdirSync(join(home, '.claude'));
    expect(agentOf([])).toEqual({ name: 'claude-code', source: 'detected' });
  });

  it('已有 .workbuddy（此前默认同步过）与 .claude：仍是 workbuddy', () => {
    mkdirSync(join(home, '.claude'));
    mkdirSync(join(home, '.workbuddy'));
    expect(agentOf([])).toEqual({ name: 'workbuddy', source: 'detected' });
  });

  it('显式指定优先：--agent 与 SKILLS_AGENT', () => {
    mkdirSync(join(home, '.claude'));
    expect(agentOf(['--agent', 'codex'])).toEqual({ name: 'codex', source: 'explicit' });
    expect(agentOf(['--agent=gemini'])).toEqual({ name: 'gemini', source: 'explicit' });
    expect(agentOf([], { SKILLS_AGENT: 'codex' })).toEqual({ name: 'codex', source: 'explicit' });
  });

  it('应用自己写下的 SKILLS_AGENT 不算显式（SKILLS_AGENT_BY_APP 标记规则不变）', () => {
    mkdirSync(join(home, '.claude'));
    expect(agentOf([], { SKILLS_AGENT: 'codex', SKILLS_AGENT_BY_APP: 'codex' })).toEqual({
      name: 'claude-code',
      source: 'detected',
    });
  });

  it('命令行没有“记住的选择”这一级：来源只会是显式、已检测到或兜底', () => {
    mkdirSync(join(home, '.claude'));
    for (const args of [[], ['--agent', 'codex']]) expect(['explicit', 'detected', 'default']).toContain(agentOf(args).source);
  });

  it('检测到的 Agent 决定读写路径', () => {
    mkdirSync(join(home, '.claude'));
    const r = cli(['--json', 'harness', 'add', 'dev'], { home, cwd });
    expect(JSON.parse(r.out).data.status).toBe('ok');
    const list = JSON.parse(cli(['--agent', 'claude-code', '--json', 'harness', 'list'], { home, cwd }).out);
    // scene-model 任务 7.8：harness 即共享场景，列表含 general；写入的是检测到的 claude-code 的配置
    expect(list.data.harnesses.map((h: { name: string }) => h.name)).toEqual(['general', 'dev']);
    expect(existsSync(join(home, '.config', 'skills-claude-code', 'config.toml'))).toBe(true);
    // workbuddy 未检测到，不参与迁移：它的配置没有被写
    expect(existsSync(join(home, '.config', 'skills', 'config.toml'))).toBe(false);
  });
});

describe('输出回归', () => {
  it('别名与大小写原样显示在 list --effective 的第一行（与改造前的 list 一致）', () => {
    expect(cli(['--agent', 'claude', 'list', '--effective'], { home, cwd }).out.split('\n')[0]).toBe('agent: claude  场景: general  模式: lenient');
    expect(cli(['--agent', 'Codex', 'list', '--effective'], { home, cwd }).out.split('\n')[0]).toBe('agent: Codex  场景: general  模式: lenient');
  });

  it('无参帮助：默认 Agent 的说明改为按检测选择', () => {
    const r = cli([], { home, cwd });
    expect(r.out.split('\n')[1]).toBe('全局选项: --agent <name>  指定目标 agent（默认按检测选择，兜底 workbuddy）');
  });
});

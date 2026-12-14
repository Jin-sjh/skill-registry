// scene-model 任务 2.5：Agent 配置 schema 2 与统一加载入口。
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { defaultConfig, saveConfig } from '../src/config.js';
import {
  agentSettings,
  legacyView,
  readAgentConfig,
  updateAgentSettings,
  writeAgentConfigV2,
} from '../src/scenes/load.js';
import type { AgentConfigV2 } from '../src/scenes/load.js';
import { emptyWorkbench, workbenchPath, writeWorkbench } from '../src/scenes/store.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const temp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'load-'));
  dirs.push(d);
  return d;
};

const v2 = (): AgentConfigV2 => ({
  schema: '2',
  active_scene: '写作',
  mode: 'strict',
  link: 'copy',
  share_registry: false,
  tier_preset: 'claude',
  overrides: {
    general: { skills: ['demo-alpha'], model: { name: 'claude-sonnet-4-5' } },
    '写作': { mcp: ['search'], model: { tier: 'max' } },
  },
  extra: { future_key: 'x', future_table: { a: 1 } },
});

describe('readAgentConfig 判别结构', () => {
  it('不存在 → missing；设置取默认值', () => {
    const f = readAgentConfig(join(temp(), 'config.toml'));
    expect(f).toEqual({ kind: 'missing' });
    expect(agentSettings(f)).toEqual({ mode: 'lenient', link: 'symlink', share_registry: true });
  });

  it('没有 schema 键 → v1，内容与 loadConfig 相同', () => {
    const path = join(temp(), 'config.toml');
    const cfg = defaultConfig();
    cfg.scenes.work = { global: ['a'] };
    saveConfig(cfg, path);
    const f = readAgentConfig(path);
    expect(f.kind).toBe('v1');
    expect(f.kind === 'v1' && f.config.scenes.work.global).toEqual(['a']);
  });

  it('schema 2 往返（覆盖三面、档位预设、未知键原样保留）', () => {
    const path = join(temp(), 'config.toml');
    writeAgentConfigV2(path, v2());
    expect(readAgentConfig(path)).toEqual({ kind: 'v2', config: v2() });
  });

  it('未知 schema 抛 CONFIG_PARSE；语法错误同样', () => {
    const dir = temp();
    writeFileSync(join(dir, 'a.toml'), 'schema = "3"\n');
    writeFileSync(join(dir, 'b.toml'), 'schema = \n');
    expect(() => readAgentConfig(join(dir, 'a.toml'))).toThrow(expect.objectContaining({ code: 'CONFIG_PARSE' }));
    expect(() => readAgentConfig(join(dir, 'b.toml'))).toThrow(expect.objectContaining({ code: 'CONFIG_PARSE' }));
  });
});

describe('updateAgentSettings 只改设置项', () => {
  it('schema 1：只改 mode，其他内容与格式不变', () => {
    const path = join(temp(), 'config.toml');
    const cfg = defaultConfig();
    cfg.scenes.work = { global: ['a', 'b'] };
    cfg.harnesses = { dev: { scene: 'work', mcp: [] } };
    saveConfig(cfg, path);
    const before = readFileSync(path, 'utf8');
    updateAgentSettings(path, { mode: 'strict' });
    expect(readFileSync(path, 'utf8')).toBe(before.replace('mode = "lenient"', 'mode = "strict"'));
  });

  it('schema 1：tier_preset 写出后可读回；未设置时不写', () => {
    const path = join(temp(), 'config.toml');
    saveConfig(defaultConfig(), path);
    expect(readFileSync(path, 'utf8')).not.toContain('tier_preset');
    expect(updateAgentSettings(path, { tier_preset: 'openai' }).tier_preset).toBe('openai');
    expect(agentSettings(readAgentConfig(path)).tier_preset).toBe('openai');
  });

  it('schema 2：只改给出的键，覆盖与未知键不变', () => {
    const path = join(temp(), 'config.toml');
    writeAgentConfigV2(path, v2());
    updateAgentSettings(path, { link: 'symlink', mode: undefined });
    expect(readAgentConfig(path)).toEqual({ kind: 'v2', config: { ...v2(), link: 'symlink' } });
  });
});

describe('legacyView（C6 之前已有模块读取用）', () => {
  it('schema 2：场景 = 共享定义套用覆盖，MCP 库取共享文件，没有 harness', () => {
    const home = temp();
    const wb = emptyWorkbench();
    wb.scenes.general = { skills: ['demo-alpha', 'demo-beta'], mcp: [], extra: {} };
    wb.scenes['写作'] = { skills: ['demo-gamma'], mcp: ['search'], extra: {} };
    wb.mcp.search = { name: 'search', type: 'stdio', command: 'npx' };
    writeWorkbench(workbenchPath(home), wb);
    const view = legacyView(home, { kind: 'v2', config: v2() });
    expect(view.scenes).toEqual({ general: { global: ['demo-alpha'] }, '写作': { global: ['demo-gamma'] } });
    expect(view.active_scene).toBe('写作');
    expect(view.mode).toBe('strict');
    expect(view.share_registry).toBe(false);
    expect(Object.keys(view.mcp ?? {})).toEqual(['search']);
    expect(view.harnesses).toEqual({});
  });

  it('schema 1 与不存在：与改动前的 loadConfig 结果相同', () => {
    expect(legacyView(temp(), { kind: 'missing' })).toEqual(defaultConfig());
    const cfg = defaultConfig();
    expect(legacyView(temp(), { kind: 'v1', config: cfg })).toBe(cfg);
  });
});

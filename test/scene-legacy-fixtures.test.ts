// scene-model C0（任务 1.1）：旧配置夹具自检。每个夹具能在沙箱里构造出来，参与的 Agent 的配置能被现有代码解析。
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { readHarnessLock } from '../src/lock.js';
import { buildContext } from '../src/sdk/context.js';
import { FIXTURES, buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('scene-legacy 夹具', () => {
  it.each(FIXTURES)('%s：可构造，配置与投影记录可解析', (name) => {
    const home = mkdtempSync(join(tmpdir(), 'sl-'));
    dirs.push(home);
    const fx = buildFixture(name, home);
    expect(fx.agents.length).toBeGreaterThan(0);
    for (const agent of fx.agents) {
      const ctx = buildContext({ agent, home, env: sandboxEnv(home, agent) });
      expect(() => loadConfig(ctx.paths.configFile)).not.toThrow();
      expect(() => readHarnessLock(ctx.paths.harnessLockFile)).not.toThrow();
    }
  });

  it('unconfigured：claude-code 被检测到但没有配置文件', () => {
    const home = mkdtempSync(join(tmpdir(), 'sl-'));
    dirs.push(home);
    buildFixture('unconfigured', home);
    const ctx = buildContext({ agent: 'claude-code', home, env: sandboxEnv(home, 'claude-code') });
    expect(existsSync(ctx.paths.configFile)).toBe(false);
    expect(existsSync(ctx.paths.viewDir)).toBe(true);
  });

  it('harness-dangling：workbuddy 的 active_harness 为 orphan，当前场景未变', () => {
    const home = mkdtempSync(join(tmpdir(), 'sl-'));
    dirs.push(home);
    buildFixture('harness-dangling', home);
    const ctx = buildContext({ agent: 'workbuddy', home, env: sandboxEnv(home, 'workbuddy') });
    const cfg = loadConfig(ctx.paths.configFile);
    expect(cfg.active_harness).toBe('orphan');
    expect(cfg.active_scene).toBe('work');
  });
});

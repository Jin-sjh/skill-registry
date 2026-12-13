// scene-model 任务 4.2：多 Agent 命令的作用对象与结果结构（规格 scene-activation“多 Agent 命令的作用对象”）。
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { SdkError } from '../src/sdk/errors.js';
import { createWorkbench } from '../src/sdk/workbench.js';
import { updateWorkbench, workbenchPath } from '../src/scenes/store.js';
import { emptyWorkbench } from '../src/scenes/workbench.js';
import { resolveTargets, runForAgents } from '../src/service/workbench.js';
import { sandboxEnv } from './fixtures/scene-legacy/build.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function home(detected: string[]): string {
  const h = mkdtempSync(join(tmpdir(), 'wt-'));
  dirs.push(h);
  const viewParent: Record<string, string> = { workbuddy: '.workbuddy', 'claude-code': '.claude', codex: '.codex', gemini: '.gemini' };
  for (const a of detected) mkdirSync(join(h, viewParent[a]), { recursive: true });
  return h;
}

describe('作用对象', () => {
  it('显式 --agent（或 SKILLS_AGENT）时只作用于它', () => {
    const h = home(['claude-code', 'codex']);
    expect(resolveTargets({ home: h, env: sandboxEnv(h), platform: process.platform, explicit: 'codex' })).toMatchObject({ agents: ['codex'], explicit: true });
    expect(resolveTargets({ home: h, env: sandboxEnv(h, 'claude-code'), platform: process.platform })).toMatchObject({ agents: ['claude-code'], explicit: true });
  });

  it('否则为全部检测到的 Agent（内置顺序，含未配置的）', () => {
    const h = home(['codex', 'claude-code', 'gemini']);
    expect(resolveTargets({ home: h, env: sandboxEnv(h), platform: process.platform })).toMatchObject({
      agents: ['claude-code', 'codex', 'gemini'],
      explicit: false,
      skipped: [],
    });
  });

  it('一个都没检测到时用兜底的默认 Agent', () => {
    const h = home([]);
    expect(resolveTargets({ home: h, env: sandboxEnv(h), platform: process.platform }).agents).toEqual(['workbuddy']);
  });

  it('被 --skip-agent 排除的 Agent 跳过并列出', () => {
    const h = home(['claude-code', 'codex']);
    const wb = emptyWorkbench();
    wb.skippedAgents = ['codex'];
    updateWorkbench(workbenchPath(h), () => wb);
    expect(resolveTargets({ home: h, env: sandboxEnv(h), platform: process.platform })).toMatchObject({ agents: ['claude-code'], skipped: ['codex'] });
  });
});

describe('逐 Agent 执行', () => {
  it('结果按 Agent 分组；一个 Agent 抛错不影响其余，该组为 error（带错误码）', () => {
    const h = home(['claude-code', 'codex']);
    const r = runForAgents({ home: h, env: sandboxEnv(h), platform: process.platform }, (ctx) => {
      if (ctx.adapter.name === 'codex') throw new SdkError('PATH_UNSAFE', '视图目录不可写');
      return { status: 'ok' as const, n: 1 };
    });
    expect(r.agents).toEqual([
      { agent: 'claude-code', status: 'ok', n: 1 },
      { agent: 'codex', status: 'error', error: { code: 'PATH_UNSAFE', message: '视图目录不可写' } },
    ]);
    expect(r.skipped).toEqual([]);
  });

  it('createWorkbench 暴露 agents()，上下文带项目根', () => {
    const h = home(['claude-code']);
    const proj = join(h, 'proj');
    const w = createWorkbench({ home: h, env: sandboxEnv(h), platform: process.platform, projectRoot: proj });
    expect(w.agents()).toMatchObject({ agents: ['claude-code'] });
    const r = w.forEach((ctx) => ({ status: 'ok' as const, root: ctx.projectRoot }));
    expect(r.agents).toEqual([{ agent: 'claude-code', status: 'ok', root: proj }]);
  });
});

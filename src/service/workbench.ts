// 多 Agent 命令的作用对象与逐 Agent 执行（scene-model design D5，任务 4.2）。
// 显式指定 Agent（--agent 或 SKILLS_AGENT）时只作用于它；否则作用于全部检测到的 Agent（检测判据与默认 Agent 选择相同，
// 含没有配置过的），按内置顺序；一个都没检测到时用兜底的默认 Agent。被 migrate --skip-agent 排除的跳过并列出。
// 每个 Agent 独立执行，抛出的异常收为该组的 error，不影响其余；业务失败与 error 都不改变退出码（0）。
import { BUILTIN_ORDER } from '../adapters/builtin/index.js';
import { isDetected } from '../adapters/detect.js';
import { allAdapters } from '../adapters/load.js';
import { buildContext } from '../sdk/context.js';
import type { AgentContext } from '../sdk/context.js';
import { toSdkError } from '../sdk/errors.js';
import { readWorkbench, workbenchPath } from '../scenes/workbench.js';

export const FALLBACK_AGENT = 'workbuddy';

export interface TargetOptions {
  home: string;
  env: Record<string, string | undefined>;
  platform: NodeJS.Platform;
  projectRoot?: string;
  explicit?: string; // 命令行上的 --agent；缺省时看 SKILLS_AGENT
}

export interface Targets {
  agents: string[];
  explicit: boolean;
  skipped: string[]; // 检测到但被 --skip-agent 排除
}

export function resolveTargets(o: TargetOptions): Targets {
  const explicit = o.explicit || o.env.SKILLS_AGENT?.trim();
  if (explicit) return { agents: [explicit], explicit: true, skipped: [] };
  let skippedSet = new Set<string>();
  try {
    skippedSet = new Set(readWorkbench(workbenchPath(o.home))?.skippedAgents ?? []);
  } catch {
    // 共享场景文件损坏：由具体命令报告
  }
  const adapters = allAdapters(o.home);
  const order = [...BUILTIN_ORDER, ...adapters.map((a) => a.name).filter((n) => !BUILTIN_ORDER.includes(n))];
  const detected = order.filter((n) => {
    const a = adapters.find((x) => x.name === n);
    try {
      return Boolean(a && isDetected(a, { home: o.home, platform: o.platform }));
    } catch {
      return false;
    }
  });
  const agents = detected.filter((n) => !skippedSet.has(n));
  const skipped = detected.filter((n) => skippedSet.has(n));
  return { agents: agents.length || skipped.length ? agents : [FALLBACK_AGENT], explicit: false, skipped };
}

export type AgentGroup<T> = ({ agent: string } & T) | { agent: string; status: 'error'; error: { code: string; message: string } };

export interface GroupResult<T> {
  agents: Array<AgentGroup<T>>;
  skipped: string[];
}

export function contextFor(o: TargetOptions, agent: string): AgentContext {
  return buildContext({ agent, home: o.home, env: o.env, platform: o.platform, projectRoot: o.projectRoot });
}

export function runForAgents<T extends { status: string }>(o: TargetOptions, fn: (ctx: AgentContext) => T, targets: Targets = resolveTargets(o)): GroupResult<T> {
  const agents: Array<AgentGroup<T>> = targets.agents.map((agent) => {
    try {
      return { agent, ...fn(contextFor(o, agent)) };
    } catch (e) {
      const err = toSdkError(e);
      return { agent, status: 'error' as const, error: { code: err.code, message: err.message } };
    }
  });
  return { agents, skipped: targets.skipped };
}

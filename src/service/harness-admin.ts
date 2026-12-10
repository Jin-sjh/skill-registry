// harness 定义的增删改查（原先在 index.ts 与 electron/api.ts 各写一份）。只读写配置，不输出文字。
// 命令行与桌面端的差异保留在参数里：加入未注册的 MCP 时，命令行给出提示但照样加入，
// 桌面端拒绝且不写配置（requireDefined）。
import type { AgentContext } from '../sdk/context.js';
import { readConfig, writeConfig } from './context.js';

export interface HarnessEntry {
  name: string;
  scene: string;
  mcp: string[];
  model: string | null;
}

export interface HarnessListResult {
  active: string | null;
  harnesses: HarnessEntry[];
}

export function listHarnesses(ctx: AgentContext): HarnessListResult {
  const cfg = readConfig(ctx);
  return {
    active: cfg.active_harness ?? null,
    harnesses: Object.entries(cfg.harnesses ?? {}).map(([name, h]) => ({
      name,
      scene: h.scene,
      mcp: h.mcp,
      model: h.model ?? null,
    })),
  };
}

export type AddHarnessResult = { status: 'duplicate' } | { status: 'ok'; scene: string };

// scene 缺省时绑定当前活动场景。
export function addHarness(ctx: AgentContext, name: string, scene?: string): AddHarnessResult {
  const cfg = readConfig(ctx);
  if (cfg.harnesses?.[name]) return { status: 'duplicate' };
  const bound = scene ?? cfg.active_scene;
  cfg.harnesses = cfg.harnesses ?? {};
  cfg.harnesses[name] = { scene: bound, mcp: [], model: undefined };
  writeConfig(ctx, cfg);
  return { status: 'ok', scene: bound };
}

export type HarnessEditResult = { status: 'missing' } | { status: 'ok' };

// 删除 harness；若它是当前激活项则清空 active_harness。MCP 定义库与场景不受影响。
export function removeHarness(ctx: AgentContext, name: string): HarnessEditResult {
  const cfg = readConfig(ctx);
  if (!cfg.harnesses?.[name]) return { status: 'missing' };
  delete cfg.harnesses[name];
  if (cfg.active_harness === name) cfg.active_harness = undefined;
  writeConfig(ctx, cfg);
  return { status: 'ok' };
}

export function setHarnessModel(ctx: AgentContext, name: string, model: string): HarnessEditResult {
  const cfg = readConfig(ctx);
  if (!cfg.harnesses?.[name]) return { status: 'missing' };
  cfg.harnesses[name].model = model;
  writeConfig(ctx, cfg);
  return { status: 'ok' };
}

export function setHarnessScene(ctx: AgentContext, name: string, scene: string): HarnessEditResult {
  const cfg = readConfig(ctx);
  if (!cfg.harnesses?.[name]) return { status: 'missing' };
  cfg.harnesses[name].scene = scene;
  writeConfig(ctx, cfg);
  return { status: 'ok' };
}

export type AddHarnessMcpResult =
  | { status: 'missing' }
  | { status: 'undefined-mcp' } // requireDefined 且 MCP 未注册：不写配置
  | { status: 'ok'; unregistered: boolean }; // unregistered：MCP 未注册但已加入（命令行会提示）

export function addHarnessMcp(
  ctx: AgentContext,
  name: string,
  mcpName: string,
  opts: { requireDefined?: boolean } = {},
): AddHarnessMcpResult {
  const cfg = readConfig(ctx);
  const h = cfg.harnesses?.[name];
  if (!h) return { status: 'missing' };
  const unregistered = !cfg.mcp?.[mcpName];
  if (unregistered && opts.requireDefined) return { status: 'undefined-mcp' };
  if (!h.mcp.includes(mcpName)) h.mcp.push(mcpName);
  writeConfig(ctx, cfg);
  return { status: 'ok', unregistered };
}

export function removeHarnessMcp(ctx: AgentContext, name: string, mcpName: string): HarnessEditResult {
  const cfg = readConfig(ctx);
  const h = cfg.harnesses?.[name];
  if (!h) return { status: 'missing' };
  h.mcp = h.mcp.filter((m) => m !== mcpName);
  writeConfig(ctx, cfg);
  return { status: 'ok' };
}

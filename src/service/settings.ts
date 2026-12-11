// 全局设置与状态概览（桌面端的 getState / setMode / setLink / setShareRegistry）。只读写配置，不输出文字。
import type { HarnessConfig, LinkMode, Mode } from '../types.js';
import type { AgentContext } from '../sdk/context.js';
import { hasProjectConfig, readConfig, writeConfig } from './context.js';

export interface Settings {
  mode: Mode;
  link: LinkMode;
  shareRegistry: boolean;
}

export function getSettings(ctx: AgentContext): Settings {
  const cfg = readConfig(ctx);
  return { mode: cfg.mode, link: cfg.link, shareRegistry: cfg.share_registry };
}

// 只改传入的字段；读一次、写一次（与桌面端逐项设置时的读写次数一致）。
export function setSettings(ctx: AgentContext, patch: Partial<Settings>): Settings {
  const cfg = readConfig(ctx);
  if (patch.mode !== undefined) cfg.mode = patch.mode;
  if (patch.link !== undefined) cfg.link = patch.link;
  if (patch.shareRegistry !== undefined) cfg.share_registry = patch.shareRegistry;
  writeConfig(ctx, cfg);
  return { mode: cfg.mode, link: cfg.link, shareRegistry: cfg.share_registry };
}

export interface StateOverview extends Settings {
  agent: string;
  activeScene: string;
  activeHarness: string | null;
  scenes: string[];
  harnesses: Record<string, HarnessConfig>;
  mcpCount: number;
  projectRoot: string | null;
  hasProject: boolean;
}

export function stateOverview(ctx: AgentContext): StateOverview {
  const cfg = readConfig(ctx);
  const root = ctx.projectRoot;
  return {
    agent: ctx.adapter.name,
    activeScene: cfg.active_scene,
    mode: cfg.mode,
    link: cfg.link,
    shareRegistry: cfg.share_registry,
    activeHarness: cfg.active_harness ?? null,
    scenes: Object.keys(cfg.scenes),
    harnesses: cfg.harnesses ?? {},
    mcpCount: Object.keys(cfg.mcp ?? {}).length,
    projectRoot: root ?? null,
    hasProject: hasProjectConfig(root),
  };
}

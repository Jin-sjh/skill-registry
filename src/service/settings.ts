// 全局设置与状态概览（桌面端的 getState / setMode / setLink / setShareRegistry）。只读写配置，不输出文字。
import { existsSync } from 'node:fs';
import type { HarnessConfig, LinkMode, Mode } from '../types.js';
import type { AgentContext } from '../sdk/context.js';
import { updateAgentSettings } from '../scenes/load.js';
import { agentSettings, readAgentConfig } from '../scenes/agent-config.js';
import { mutateSceneModel } from '../scenes/model-write.js';
import { BUILTIN_PRESETS, defaultPreset, presetOf } from '../scenes/tiers.js';
import { isTier, readWorkbench, TIERS, workbenchPath } from '../scenes/workbench.js';
import type { Tier } from '../scenes/workbench.js';
import { migrationGate } from './migration.js';
import { hasProjectConfig, readConfig } from './context.js';
import { listHarnessScenes } from './harness-scene.js';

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
// 新旧两种结构都只改这几个键，不触发迁移（scene-model：稳定分组 settings 的语义不变）。
export function setSettings(ctx: AgentContext, patch: Partial<Settings>): Settings {
  const s = updateAgentSettings(ctx.paths.configFile, { mode: patch.mode, link: patch.link, share_registry: patch.shareRegistry });
  return { mode: s.mode, link: s.link, shareRegistry: s.share_registry };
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

// scene-model（design D12）：本 Agent 已在场景模型里时，harnesses 由场景生成，activeHarness 为当前场景（有 MCP 或模型时）
function harnessView(ctx: AgentContext): Pick<StateOverview, 'activeHarness' | 'harnesses'> | undefined {
  if (!existsSync(workbenchPath(ctx.home)) || readAgentConfig(ctx.paths.configFile).kind !== 'v2') return undefined;
  const list = listHarnessScenes(ctx);
  const harnesses: Record<string, HarnessConfig> = {};
  for (const h of list.harnesses) harnesses[h.name] = { scene: h.scene, mcp: h.mcp, ...(h.model ? { model: h.model } : {}) };
  const cur = list.active ? harnesses[list.active] : undefined;
  return { harnesses, activeHarness: cur && (cur.mcp.length || cur.model) ? list.active : null };
}

export function stateOverview(ctx: AgentContext): StateOverview {
  const cfg = readConfig(ctx);
  const root = ctx.projectRoot;
  const hv = harnessView(ctx);
  return {
    agent: ctx.adapter.name,
    activeScene: cfg.active_scene,
    mode: cfg.mode,
    link: cfg.link,
    shareRegistry: cfg.share_registry,
    activeHarness: hv ? hv.activeHarness : (cfg.active_harness ?? null),
    scenes: Object.keys(cfg.scenes),
    harnesses: hv ? hv.harnesses : (cfg.harnesses ?? {}),
    mcpCount: Object.keys(cfg.mcp ?? {}).length,
    projectRoot: root ?? null,
    hasProject: hasProjectConfig(root),
  };
}

// ---- config get / set（scene-model design D10，任务 7.2）----
// 按 Agent 的键（mode、link、share-registry、tier-preset）只改目标 Agent 的配置，不触发迁移；
// tiers.<预设>.<档位> 写共享场景文件（改场景模型，经迁移入口）。

const AGENT_KEYS = ['mode', 'link', 'share-registry', 'tier-preset'] as const;
type AgentKey = (typeof AGENT_KEYS)[number];
const KEY_HELP = [...AGENT_KEYS, 'tiers.<预设>.<档位>'];

export type ConfigValue = string | boolean | null;
export type ConfigGetResult =
  | { status: 'ok'; key: string; value: ConfigValue }
  | { status: 'ok'; values: Record<string, ConfigValue> }
  | { status: 'unknown-key'; key: string; keys: string[] };
export type ConfigSetResult =
  | { status: 'ok'; key: string; value: ConfigValue }
  | { status: 'unknown-key'; key: string; keys: string[] }
  | { status: 'invalid-value'; key: string; value: string; expected: string }
  | { status: 'unknown-preset'; preset: string; presets: string[] }
  | { status: 'migration-required' };

function userPresets(ctx: AgentContext): Record<string, Partial<Record<Tier, string>>> {
  return readWorkbench(workbenchPath(ctx.home))?.tierPresets ?? {};
}

function agentValue(ctx: AgentContext, key: AgentKey): ConfigValue {
  const s = agentSettings(readAgentConfig(ctx.paths.configFile));
  if (key === 'mode') return s.mode;
  if (key === 'link') return s.link;
  if (key === 'share-registry') return s.share_registry;
  return s.tier_preset || defaultPreset(ctx.adapter.name);
}

const tierKey = (key: string): { preset: string; tier: string } | undefined => {
  const m = /^tiers\.([A-Za-z0-9_-]+)\.([^.]+)$/.exec(key);
  return m ? { preset: m[1], tier: m[2] } : undefined;
};

export function configGet(ctx: AgentContext, key?: string): ConfigGetResult {
  const presets = userPresets(ctx);
  if (key === undefined) {
    const values: Record<string, ConfigValue> = {};
    for (const k of AGENT_KEYS) values[k] = agentValue(ctx, k);
    for (const p of [...new Set([...Object.keys(BUILTIN_PRESETS), ...Object.keys(presets)])]) {
      const map = presetOf(p, presets);
      for (const t of TIERS) if (map[t]) values[`tiers.${p}.${t}`] = map[t]!;
    }
    return { status: 'ok', values };
  }
  if ((AGENT_KEYS as readonly string[]).includes(key)) return { status: 'ok', key, value: agentValue(ctx, key as AgentKey) };
  const tk = tierKey(key);
  if (tk && isTier(tk.tier)) return { status: 'ok', key, value: presetOf(tk.preset, presets)[tk.tier] ?? null };
  return { status: 'unknown-key', key, keys: KEY_HELP };
}

export function configSet(ctx: AgentContext, key: string, value: string): ConfigSetResult {
  const invalid = (expected: string): ConfigSetResult => ({ status: 'invalid-value', key, value, expected });
  switch (key) {
    case 'mode':
      if (value !== 'strict' && value !== 'lenient') return invalid('strict 或 lenient');
      updateAgentSettings(ctx.paths.configFile, { mode: value });
      return { status: 'ok', key, value };
    case 'link':
      if (!['symlink', 'copy', 'auto'].includes(value)) return invalid('symlink、copy 或 auto');
      updateAgentSettings(ctx.paths.configFile, { link: value as LinkMode });
      return { status: 'ok', key, value };
    case 'share-registry':
      if (value !== 'true' && value !== 'false') return invalid('true 或 false');
      updateAgentSettings(ctx.paths.configFile, { share_registry: value === 'true' });
      return { status: 'ok', key, value: value === 'true' };
    case 'tier-preset': {
      const presets = [...new Set([...Object.keys(BUILTIN_PRESETS), ...Object.keys(userPresets(ctx))])];
      if (!presets.includes(value)) return { status: 'unknown-preset', preset: value, presets };
      updateAgentSettings(ctx.paths.configFile, { tier_preset: value });
      return { status: 'ok', key, value };
    }
  }
  const tk = tierKey(key);
  if (!tk) return { status: 'unknown-key', key, keys: KEY_HELP };
  if (!isTier(tk.tier)) return invalid(`档位为 ${TIERS.join('、')} 之一`);
  if (!value) return invalid('非空的模型名');
  const g = migrationGate(ctx, 'config set', { key });
  if (g.status === 'migration-required') return { status: 'migration-required' };
  mutateSceneModel({ home: ctx.home, env: ctx.env, platform: ctx.platform }, (m) => {
    m.workbench.tierPresets[tk.preset] = { ...m.workbench.tierPresets[tk.preset], [tk.tier]: value };
  });
  return { status: 'ok', key, value };
}

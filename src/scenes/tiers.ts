// 模型档位与预设（scene-model design D7，任务 5.5）。
// 投影时：场景（或覆盖）给了模型名就用它；否则按 Agent 的预设把档位换成模型名；预设里没有该档位时标 tier-unmapped、跳过，不取近似。
import type { SceneModel, Tier } from './workbench.js';

// claude 为 Claude Code 官方别名；openai、gemini、custom 留空（模型名变化快，由用户在 [tiers.presets.<名>] 中填写）
export const BUILTIN_PRESETS: Record<string, Partial<Record<Tier, string>>> = {
  claude: { lite: 'haiku', standard: 'sonnet', pro: 'opus', fast: 'haiku', max: 'fable' },
  openai: {},
  gemini: {},
  custom: {},
};

const AGENT_DEFAULTS: Record<string, string> = { 'claude-code': 'claude', codex: 'openai' };

// 各 Agent 的缺省预设；CodeBuddy 的 models.json 是否接受别名未确认，归 custom
export function defaultPreset(agent: string): string {
  return AGENT_DEFAULTS[agent] ?? 'custom';
}

export type ModelResolution =
  | { kind: 'none' } // 场景没有模型：不改模型字段
  | { kind: 'name'; name: string; tier?: Tier; preset?: string }
  | { kind: 'tier-unmapped'; tier: Tier; preset: string };

// 用户预设按档位覆盖同名内置预设，也可以新增预设
export function presetOf(name: string, userPresets: Record<string, Partial<Record<Tier, string>>>): Partial<Record<Tier, string>> {
  return { ...(BUILTIN_PRESETS[name] ?? {}), ...(userPresets[name] ?? {}) };
}

export function resolveModel(o: {
  model?: SceneModel;
  agent: string;
  tierPreset?: string; // Agent 配置的 tier_preset
  userPresets: Record<string, Partial<Record<Tier, string>>>;
}): ModelResolution {
  if (o.model?.name) return { kind: 'name', name: o.model.name };
  const tier = o.model?.tier;
  if (!tier) return { kind: 'none' };
  const preset = o.tierPreset || defaultPreset(o.agent);
  const name = presetOf(preset, o.userPresets)[tier];
  return name ? { kind: 'name', name, tier, preset } : { kind: 'tier-unmapped', tier, preset };
}

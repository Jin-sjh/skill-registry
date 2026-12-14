// 每个 Agent 的 config.toml 的统一加载入口（scene-model design D1、任务 2.5）。只读：写入在 load.ts。
//
// 两种结构并存于迁移前后：
// - schema 1（旧结构，没有 schema 键）：场景、MCP 定义库与 harness 都在这个文件里；
// - schema 2：只有该 Agent 自己的状态（当前场景、模式、同步方式、共享注册表、档位预设）与它对场景的覆盖，
//   场景定义与 MCP 定义库在共享的 workbench.toml。
//
// 已有模块在 C6 之前仍按旧的 SkillsConfig 形状读取：legacyView 对 schema 2 的文件用共享定义套用覆盖，
// 拼出等价的旧形状（场景 = 生效的技能列表，MCP 库 = 共享定义库，没有 harness）。
import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'smol-toml';
import { defaultConfig, loadConfig } from '../config.js';
import type { SkillsConfig } from '../config.js';
import { SdkError } from '../sdk/errors.js';
import type { LinkMode, Mode } from '../types.js';
import { parseSceneModel, readWorkbench, sceneModelInline, workbenchPath } from './workbench.js';
import type { SceneModel, Workbench } from './workbench.js';
import { tomlArray, tomlHeader, tomlKey, tomlString, tomlValue } from './toml.js';

export interface SceneOverride {
  skills?: string[];
  mcp?: string[];
  model?: SceneModel;
}

export interface AgentConfigV2 {
  schema: '2';
  active_scene: string;
  mode: Mode;
  link: LinkMode;
  share_registry: boolean;
  tier_preset?: string;
  overrides: Record<string, SceneOverride>;
  extra: Record<string, unknown>; // 未知的顶层键，原样写回
}

export type AgentConfigFile =
  | { kind: 'missing' }
  | { kind: 'v1'; config: SkillsConfig }
  | { kind: 'v2'; config: AgentConfigV2 };

export interface AgentSettings {
  mode: Mode;
  link: LinkMode;
  share_registry: boolean;
  tier_preset?: string;
}

const isTable = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const V2_KEYS = new Set(['schema', 'active_scene', 'mode', 'link', 'share_registry', 'tier_preset', 'overrides']);

function parseToml(path: string): Record<string, unknown> {
  try {
    return parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  } catch (e) {
    throw new SdkError('CONFIG_PARSE', e instanceof Error ? e.message : String(e), { path, cause: e });
  }
}

export function parseAgentConfigV2(doc: Record<string, unknown>): AgentConfigV2 {
  const overrides: Record<string, SceneOverride> = {};
  for (const [scene, raw] of Object.entries(isTable(doc.overrides) ? doc.overrides : {})) {
    if (!isTable(raw)) continue;
    const o: SceneOverride = {};
    if (Array.isArray(raw.skills)) o.skills = strList(raw.skills);
    if (Array.isArray(raw.mcp)) o.mcp = strList(raw.mcp);
    const model = parseSceneModel(raw.model);
    if (model) o.model = model;
    overrides[scene] = o;
  }
  const cfg: AgentConfigV2 = {
    schema: '2',
    active_scene: String(doc.active_scene ?? 'general'),
    mode: doc.mode === 'strict' ? 'strict' : 'lenient',
    link: doc.link === 'copy' || doc.link === 'auto' ? doc.link : 'symlink',
    share_registry: doc.share_registry !== false,
    overrides,
    extra: Object.fromEntries(Object.entries(doc).filter(([k]) => !V2_KEYS.has(k))),
  };
  if (typeof doc.tier_preset === 'string' && doc.tier_preset) cfg.tier_preset = doc.tier_preset;
  return cfg;
}

// 读取并判别结构。文件不存在返回 missing；无法解析抛 CONFIG_PARSE（与旧的 loadConfig 相同）。
export function readAgentConfig(path: string): AgentConfigFile {
  if (!existsSync(path)) return { kind: 'missing' };
  const doc = parseToml(path);
  if (doc.schema === '2') return { kind: 'v2', config: parseAgentConfigV2(doc) };
  if (doc.schema !== undefined) {
    throw new SdkError('CONFIG_PARSE', `不支持的配置 schema: ${String(doc.schema)}`, { path });
  }
  return { kind: 'v1', config: loadConfig(path) };
}

export function serializeAgentConfigV2(cfg: AgentConfigV2): string {
  const lines: string[] = [
    'schema = "2"',
    `active_scene = ${tomlString(cfg.active_scene)}`,
    `mode = ${tomlString(cfg.mode)}`,
    `link = ${tomlString(cfg.link)}`,
    `share_registry = ${cfg.share_registry}`,
  ];
  if (cfg.tier_preset) lines.push(`tier_preset = ${tomlString(cfg.tier_preset)}`);
  for (const [k, v] of Object.entries(cfg.extra)) if (!isTable(v)) lines.push(`${tomlKey(k)} = ${tomlValue(v)}`);
  lines.push('');
  for (const [scene, o] of Object.entries(cfg.overrides)) {
    lines.push(tomlHeader(['overrides', scene]));
    if (o.skills) lines.push(`skills = ${tomlArray(o.skills)}`);
    if (o.mcp) lines.push(`mcp = ${tomlArray(o.mcp)}`);
    if (o.model) lines.push(`model = ${sceneModelInline(o.model)}`);
    lines.push('');
  }
  for (const [k, v] of Object.entries(cfg.extra)) {
    if (!isTable(v)) continue;
    lines.push(tomlHeader([k]));
    for (const [kk, vv] of Object.entries(v)) lines.push(`${tomlKey(kk)} = ${tomlValue(vv)}`);
    lines.push('');
  }
  return lines.join('\n');
}

export function agentSettings(file: AgentConfigFile): AgentSettings {
  const c = file.kind === 'missing' ? defaultConfig() : file.config;
  const s: AgentSettings = { mode: c.mode, link: c.link, share_registry: c.share_registry };
  if (c.tier_preset) s.tier_preset = c.tier_preset;
  return s;
}

// 旧形状的视图（供 C6 之前的已有模块读取）。schema 2 的文件需要共享场景文件；它不存在时按只有空 general 处理。
export function legacyView(home: string, file: AgentConfigFile): SkillsConfig {
  if (file.kind === 'missing') return defaultConfig();
  if (file.kind === 'v1') return file.config;
  return legacyViewFrom(readWorkbench(workbenchPath(home)), file.config);
}

// 给定共享定义与 schema 2 配置拼出旧形状（读命令在内存迁移结果上使用，scene-model 任务 3.4）。
export function legacyViewFrom(wb: Workbench | undefined, c: AgentConfigV2): SkillsConfig {
  const shared = wb?.scenes ?? { general: { skills: [], mcp: [], extra: {} } };
  const scenes: SkillsConfig['scenes'] = {};
  for (const [name, def] of Object.entries(shared)) scenes[name] = { global: c.overrides[name]?.skills ?? def.skills };
  const cfg: SkillsConfig = {
    active_scene: c.active_scene,
    mode: c.mode,
    link: c.link,
    share_registry: c.share_registry,
    scenes,
    mcp: Object.fromEntries(Object.entries(wb?.mcp ?? {}).map(([n, d]) => [n, { ...d }])),
    harnesses: {},
  };
  if (c.tier_preset) cfg.tier_preset = c.tier_preset;
  return cfg;
}

export function loadLegacyView(home: string, path: string): SkillsConfig {
  return legacyView(home, readAgentConfig(path));
}

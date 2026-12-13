// 共享场景文件 workbench.toml（scene-model design D1）：全部 Agent 共用的场景定义、MCP 定义库、
// 档位预设、harness 改名记录与项目登记表。每个 Agent 自己的状态（当前场景、模式、覆盖等）仍在各自的 config.toml。
//
// 本文件只读（解析、读取、序列化）：`store orphans` 等只读命令的调用链只经过这里（静态守卫）。
// 写入与写锁在 store.ts。损坏或结构不对时抛 WORKBENCH_PARSE，不当作“没有共享文件”。
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { SdkError } from '../sdk/errors.js';
import type { MCPDefinition } from '../types.js';
import { tomlArray, tomlHeader, tomlInline, tomlKey, tomlString, tomlValue } from './toml.js';

export const TIERS = ['lite', 'standard', 'pro', 'fast', 'max'] as const;
export type Tier = (typeof TIERS)[number];

// 场景的模型面：共享定义用档位；Agent 的覆盖可以写具体模型名（优先于档位）。
export interface SceneModel {
  tier?: Tier;
  name?: string;
}

export interface SceneDef {
  skills: string[]; // 技能名或 名@范围
  mcp: string[]; // 定义库中的名字
  model?: SceneModel;
  extra: Record<string, unknown>; // 预留面（instructions、knowledge、env、commands、permissions）与未知键，原样写回
}

export interface McpLibraryDef extends MCPDefinition {
  server_name?: string; // 投影到 Agent 文件里的键；缺省等于 name
}

export interface Workbench {
  schema: '1';
  migratedFrom: string[]; // 已纳入共享模型的 Agent
  skippedAgents: string[]; // migrate --skip-agent 排除的 Agent
  scenes: Record<string, SceneDef>;
  mcp: Record<string, McpLibraryDef>;
  tierPresets: Record<string, Partial<Record<Tier, string>>>; // 用户自定义的预设（同名覆盖内置）
  harnessAliases: Record<string, string>; // 迁移时 harness 改名：旧名 → 新场景名
  projects: Array<{ path: string }>;
}

export const WORKBENCH_FILE = 'workbench.toml';
export const WORKBENCH_LOCK = 'workbench.lock';

export function workbenchPath(home: string): string {
  return join(home, '.config', 'skills', WORKBENCH_FILE);
}

export function emptyScene(): SceneDef {
  return { skills: [], mcp: [], extra: {} };
}

export function emptyWorkbench(): Workbench {
  return {
    schema: '1',
    migratedFrom: [],
    skippedAgents: [],
    scenes: { general: emptyScene() },
    mcp: {},
    tierPresets: {},
    harnessAliases: {},
    projects: [],
  };
}

const SCENE_KEYS = new Set(['skills', 'mcp', 'model']);

function corrupt(path: string, reason: string, cause?: unknown): SdkError {
  return new SdkError('WORKBENCH_PARSE', `共享场景文件无法读取: ${path}（${reason}）。请修复该文件，或用 skills migrate --rollback 回到迁移前。`, {
    path,
    cause,
  });
}

const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const strMap = (v: unknown): Record<string, string> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x)])) : undefined;
const isTable = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);

export function isTier(v: unknown): v is Tier {
  return typeof v === 'string' && (TIERS as readonly string[]).includes(v);
}

export function parseSceneModel(v: unknown): SceneModel | undefined {
  if (!isTable(v)) return undefined;
  const model: SceneModel = {};
  if (isTier(v.tier)) model.tier = v.tier;
  if (typeof v.name === 'string' && v.name) model.name = v.name;
  return model.tier || model.name ? model : undefined;
}

export function parseSceneDef(v: unknown): SceneDef {
  const raw = isTable(v) ? v : {};
  const extra = Object.fromEntries(Object.entries(raw).filter(([k]) => !SCENE_KEYS.has(k)));
  const def: SceneDef = { skills: strList(raw.skills), mcp: strList(raw.mcp), extra };
  const model = parseSceneModel(raw.model);
  if (model) def.model = model;
  return def;
}

function parseMcpLibrary(v: unknown): Record<string, McpLibraryDef> {
  const out: Record<string, McpLibraryDef> = {};
  if (!Array.isArray(v)) return out;
  for (const item of v) {
    const r = isTable(item) ? item : {};
    const name = String(r.name ?? '').trim();
    if (!name) continue;
    const def: McpLibraryDef = { name, type: r.type === 'remote' ? 'remote' : 'stdio' };
    if (r.server_name) def.server_name = String(r.server_name);
    if (r.command) def.command = String(r.command);
    if (Array.isArray(r.args)) def.args = r.args.map(String);
    const env = strMap(r.env);
    if (env) def.env = env;
    if (r.url) def.url = String(r.url);
    const headers = strMap(r.headers);
    if (headers) def.headers = headers;
    if (r.description) def.description = String(r.description);
    out[name] = def;
  }
  return out;
}

export function parseWorkbench(text: string, path: string): Workbench {
  let doc: Record<string, unknown>;
  try {
    doc = parse(text) as Record<string, unknown>;
  } catch (e) {
    throw corrupt(path, e instanceof Error ? e.message.split('\n')[0] : String(e), e);
  }
  if (doc.schema !== '1') throw corrupt(path, `不支持的 schema: ${String(doc.schema ?? '(缺失)')}`);
  const scenes = Object.fromEntries(Object.entries(isTable(doc.scenes) ? doc.scenes : {}).map(([n, v]) => [n, parseSceneDef(v)]));
  if (!scenes.general) scenes.general = emptyScene();
  const tiers = isTable(doc.tiers) && isTable(doc.tiers.presets) ? doc.tiers.presets : {};
  const tierPresets = Object.fromEntries(
    Object.entries(tiers).map(([name, v]) => [
      name,
      Object.fromEntries(Object.entries(isTable(v) ? v : {}).filter(([k]) => isTier(k)).map(([k, x]) => [k, String(x)])),
    ]),
  );
  return {
    schema: '1',
    migratedFrom: strList(doc.migrated_from),
    skippedAgents: strList(doc.skipped_agents),
    scenes,
    mcp: parseMcpLibrary(doc.mcp),
    tierPresets,
    harnessAliases: strMap(doc.harness_aliases) ?? {},
    projects: (Array.isArray(doc.projects) ? doc.projects : []).filter(isTable).map((p) => ({ path: String(p.path ?? '') })).filter((p) => p.path),
  };
}

// 不存在返回 undefined；存在但无法解析抛 WORKBENCH_PARSE。
export function readWorkbench(path: string): Workbench | undefined {
  if (!existsSync(path)) return undefined;
  return parseWorkbench(readFileSync(path, 'utf8'), path);
}

export function sceneModelInline(model: SceneModel): string {
  const parts: Record<string, string> = {};
  if (model.tier) parts.tier = model.tier;
  if (model.name) parts.name = model.name;
  return tomlInline(parts);
}

export function serializeWorkbench(wb: Workbench): string {
  const lines: string[] = ['schema = "1"', `migrated_from = ${tomlArray(wb.migratedFrom)}`];
  if (wb.skippedAgents.length) lines.push(`skipped_agents = ${tomlArray(wb.skippedAgents)}`);
  lines.push('');
  for (const [name, scene] of Object.entries(wb.scenes)) {
    lines.push(tomlHeader(['scenes', name]));
    lines.push(`skills = ${tomlArray(scene.skills)}`);
    lines.push(`mcp = ${tomlArray(scene.mcp)}`);
    if (scene.model) lines.push(`model = ${sceneModelInline(scene.model)}`);
    for (const [k, v] of Object.entries(scene.extra)) lines.push(`${tomlKey(k)} = ${tomlValue(v)}`);
    lines.push('');
  }
  for (const def of Object.values(wb.mcp)) {
    lines.push(tomlHeader(['mcp'], true));
    lines.push(`name = ${tomlString(def.name)}`);
    if (def.server_name && def.server_name !== def.name) lines.push(`server_name = ${tomlString(def.server_name)}`);
    lines.push(`type = ${tomlString(def.type)}`);
    if (def.command) lines.push(`command = ${tomlString(def.command)}`);
    if (def.args?.length) lines.push(`args = ${tomlArray(def.args)}`);
    if (def.env && Object.keys(def.env).length) lines.push(`env = ${tomlInline(def.env)}`);
    if (def.url) lines.push(`url = ${tomlString(def.url)}`);
    if (def.headers && Object.keys(def.headers).length) lines.push(`headers = ${tomlInline(def.headers)}`);
    if (def.description) lines.push(`description = ${tomlString(def.description)}`);
    lines.push('');
  }
  for (const [name, preset] of Object.entries(wb.tierPresets)) {
    lines.push(tomlHeader(['tiers', 'presets', name]));
    for (const tier of TIERS) if (preset[tier]) lines.push(`${tier} = ${tomlString(preset[tier]!)}`);
    lines.push('');
  }
  if (Object.keys(wb.harnessAliases).length) {
    lines.push('[harness_aliases]');
    for (const [from, to] of Object.entries(wb.harnessAliases)) lines.push(`${tomlKey(from)} = ${tomlString(to)}`);
    lines.push('');
  }
  for (const p of wb.projects) {
    lines.push(tomlHeader(['projects'], true));
    lines.push(`path = ${tomlString(p.path)}`);
    lines.push('');
  }
  return lines.join('\n');
}


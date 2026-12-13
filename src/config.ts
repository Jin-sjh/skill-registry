import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parse } from 'smol-toml';
import { tomlArray, tomlHeader, tomlInline, tomlString } from './scenes/toml.js';
import { SdkError } from './sdk/errors.js';
import type { HarnessConfig, LinkMode, MCPDefinition, Mode } from './types.js';

export interface Scene {
  global: string[];
}

export interface SkillsConfig {
  active_scene: string;
  mode: Mode;
  link: LinkMode;
  share_registry: boolean; // 默认 true：所有 agent 共享一个 registry
  scenes: Record<string, Scene>;
  active_harness?: string; // 当前激活的 harness（可选，未设置=仅 scene 模式）
  mcp?: Record<string, MCPDefinition>; // MCP 定义库（[[mcp]]，按 name 索引）
  harnesses?: Record<string, HarnessConfig>; // harness 预设（[harness.<name>]）
  tier_preset?: string; // 档位预设（scene-model）；迁移前也可设置，未设置时不写出
}

export interface ProjectScene {
  project: string[];
}

export interface ProjectConfig {
  name?: string;
  inherit_global: boolean;
  scene?: string; // 项目固定的场景（scene-model D6）；没有时跟随各 Agent 的当前场景
  scenes: Record<string, ProjectScene>;
}

// 路径不再是模块常量：由调用方从 AgentContext（sdk/context.ts）取得后传入。
// 旧的“无参 + 模块常量”写法与迁移期兼容层已在 C6 删除。

export function projectConfigPath(projectRoot: string): string {
  return join(projectRoot, '.skills.toml');
}

export function projectViewDir(projectRoot: string, projectViewName: string): string {
  return join(projectRoot, projectViewName, 'skills');
}

export function projectLockPath(projectRoot: string): string {
  return join(projectRoot, '.skills.lock');
}

function hasProjectMarker(dir: string): boolean {
  return existsSync(projectConfigPath(dir)) || existsSync(join(dir, '.git'));
}

export function findProjectRoot(cwd = process.cwd()): string | undefined {
  let current = resolve(cwd);
  while (true) {
    if (hasProjectMarker(current)) return current;
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

export function defaultConfig(): SkillsConfig {
  return {
    active_scene: 'general',
    mode: 'lenient',
    link: 'symlink',
    share_registry: true,
    scenes: { general: { global: [] } },
    mcp: {},
    harnesses: {},
  };
}

// 解析当前生效的 registry 目录：
// - share_registry 默认开启（true）→ 全部 agent 共用共享 registry（<home>/.skills-registry）；
// - 显式 share_registry = false → 退回当前 agent 的专属 registry。
export interface RegistryDirs {
  registryDir: string;
  sharedRegistryDir: string;
}

export function resolveRegistryDir(dirs: RegistryDirs, cfg: SkillsConfig): string {
  return cfg.share_registry === false ? dirs.registryDir : dirs.sharedRegistryDir;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

function strMap(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) out[k] = String(v);
  return out;
}

// 解析 [[mcp]] 数组为按 name 索引的定义库
function parseMcp(parsed: Record<string, any>): Record<string, MCPDefinition> {
  const mcp: Record<string, MCPDefinition> = {};
  if (!Array.isArray(parsed.mcp)) return mcp;
  for (const raw of parsed.mcp) {
    const r = (raw ?? {}) as Record<string, any>;
    const name = String(r.name ?? '').trim();
    if (!name) continue;
    mcp[name] = {
      name,
      type: r.type === 'remote' ? 'remote' : 'stdio',
      command: r.command ? String(r.command) : undefined,
      args: Array.isArray(r.args) ? r.args.map(String) : undefined,
      env: strMap(r.env),
      url: r.url ? String(r.url) : undefined,
      headers: strMap(r.headers),
      description: r.description ? String(r.description) : undefined,
    };
  }
  return mcp;
}

// 解析 [harness.<name>] 环境预设
function parseHarnesses(parsed: Record<string, any>): Record<string, HarnessConfig> {
  const harnesses: Record<string, HarnessConfig> = {};
  if (!parsed.harness || typeof parsed.harness !== 'object' || Array.isArray(parsed.harness)) {
    return harnesses;
  }
  for (const [name, value] of Object.entries(parsed.harness)) {
    const h = (value ?? {}) as Record<string, any>;
    harnesses[name] = {
      scene: String(h.scene ?? 'general'),
      mcp: Array.isArray(h.mcp) ? h.mcp.map(String) : [],
      model: h.model ? String(h.model) : undefined,
    };
  }
  return harnesses;
}

// 解析失败时抛 SdkError（错误码区分全局与项目配置），message 保持解析器原文，与改造前一致。
function parseToml(path: string, code: 'CONFIG_PARSE' | 'PROJECT_CONFIG_PARSE'): Record<string, any> {
  const text = readFileSync(path, 'utf8');
  try {
    return parse(text) as Record<string, any>;
  } catch (e) {
    throw new SdkError(code, e instanceof Error ? e.message : String(e), { path, cause: e });
  }
}

export function loadConfig(path: string): SkillsConfig {
  if (!existsSync(path)) return defaultConfig();
  const parsed = parseToml(path, 'CONFIG_PARSE');
  const rawScenes = parsed.scenes && typeof parsed.scenes === 'object'
    ? parsed.scenes
    : { general: {} };
  const scenes: Record<string, Scene> = Object.fromEntries(
    Object.entries(rawScenes).map(([name, value]: [string, any]) => [
      name,
      { global: stringList(value?.global ?? value?.enabled) },
    ]),
  );
  if (Object.keys(scenes).length === 0) scenes.general = { global: [] };
  return {
    active_scene: String(parsed.active_scene ?? parsed.active ?? 'general'),
    mode: parsed.mode === 'strict' ? 'strict' : 'lenient',
    link: parsed.link === 'copy' || parsed.link === 'auto' ? parsed.link : 'symlink',
    share_registry: parsed.share_registry !== false,
    scenes,
    active_harness: parsed.active_harness ? String(parsed.active_harness) : undefined,
    mcp: parseMcp(parsed),
    harnesses: parseHarnesses(parsed),
    ...(typeof parsed.tier_preset === 'string' && parsed.tier_preset ? { tier_preset: parsed.tier_preset } : {}),
  };
}

// 写出全局配置。所有名字与值经 scenes/toml.ts 转义（I-002）；只含普通字符时输出与改动前逐字节相同。
export function saveConfig(cfg: SkillsConfig, path: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const lines: string[] = [
    `active_scene = ${tomlString(cfg.active_scene)}`,
    `mode = ${tomlString(cfg.mode)}`,
    `link = ${tomlString(cfg.link)}`,
    `share_registry = ${cfg.share_registry}`,
  ];
  if (cfg.active_harness) lines.push(`active_harness = ${tomlString(cfg.active_harness)}`);
  if (cfg.tier_preset) lines.push(`tier_preset = ${tomlString(cfg.tier_preset)}`);
  lines.push('');
  for (const [name, scene] of Object.entries(cfg.scenes)) {
    lines.push(tomlHeader(['scenes', name]));
    lines.push(`global = ${tomlArray(scene.global)}`);
    lines.push('');
  }
  for (const def of Object.values(cfg.mcp ?? {})) {
    lines.push(tomlHeader(['mcp'], true));
    lines.push(`name = ${tomlString(def.name)}`);
    lines.push(`type = ${tomlString(def.type)}`);
    if (def.command) lines.push(`command = ${tomlString(def.command)}`);
    if (def.args?.length) lines.push(`args = ${tomlArray(def.args)}`);
    if (def.env && Object.keys(def.env).length) lines.push(`env = ${tomlInline(def.env)}`);
    if (def.url) lines.push(`url = ${tomlString(def.url)}`);
    if (def.headers && Object.keys(def.headers).length) lines.push(`headers = ${tomlInline(def.headers)}`);
    if (def.description) lines.push(`description = ${tomlString(def.description)}`);
    lines.push('');
  }
  for (const [name, h] of Object.entries(cfg.harnesses ?? {})) {
    lines.push(tomlHeader(['harness', name]));
    lines.push(`scene = ${tomlString(h.scene)}`);
    lines.push(`mcp = ${tomlArray(h.mcp)}`);
    if (h.model) lines.push(`model = ${tomlString(h.model)}`);
    lines.push('');
  }
  writeFileSync(path, lines.join('\n'));
}

export function defaultProjectConfig(): ProjectConfig {
  return { inherit_global: true, scenes: {} };
}

export function loadProjectConfig(projectRoot: string): ProjectConfig {
  const path = projectConfigPath(projectRoot);
  if (!existsSync(path)) return defaultProjectConfig();
  const parsed = parseToml(path, 'PROJECT_CONFIG_PARSE');
  const rawScenes = parsed.scenes && typeof parsed.scenes === 'object' ? parsed.scenes : {};
  const scenes: Record<string, ProjectScene> = Object.fromEntries(
    Object.entries(rawScenes).map(([name, value]: [string, any]) => [
      name,
      { project: stringList(value?.project ?? value?.enabled) },
    ]),
  );
  return {
    name: parsed.name ? String(parsed.name) : undefined,
    inherit_global: parsed.inherit_global !== false,
    ...(typeof parsed.scene === 'string' && parsed.scene ? { scene: parsed.scene } : {}),
    scenes,
  };
}

export function saveProjectConfig(projectRoot: string, cfg: ProjectConfig): void {
  mkdirSync(projectRoot, { recursive: true });
  const path = projectConfigPath(projectRoot);
  const lines: string[] = [];
  if (cfg.name) lines.push(`name = ${tomlString(cfg.name)}`);
  lines.push(`inherit_global = ${cfg.inherit_global}`);
  if (cfg.scene) lines.push(`scene = ${tomlString(cfg.scene)}`);
  lines.push('');
  for (const [name, scene] of Object.entries(cfg.scenes)) {
    lines.push(tomlHeader(['scenes', name]));
    lines.push(`project = ${tomlArray(scene.project)}`);
    lines.push('');
  }
  writeFileSync(path, lines.join('\n'));
}

export function activeGlobalEnabled(cfg: SkillsConfig): string[] {
  return cfg.scenes[cfg.active_scene]?.global ?? [];
}

// Legacy alias retained for callers that only need the active global subscription.
export const activeEnabled = activeGlobalEnabled;

export function activeProjectEnabled(
  cfg: ProjectConfig,
  scene: string,
): string[] {
  return cfg.scenes[scene]?.project ?? [];
}

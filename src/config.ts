import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parse } from 'smol-toml';
import { AGENT_NAME, AGENT_PROFILE } from './agent.js';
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
}

export interface ProjectScene {
  project: string[];
}

export interface ProjectConfig {
  name?: string;
  inherit_global: boolean;
  scenes: Record<string, ProjectScene>;
}

const AGENT = AGENT_NAME;

// ---- profile 驱动路径（AGENT_PROFILE 来自 agent.ts，先于本模块求值）----
export const REGISTRY_DIR = AGENT_PROFILE.registryDir; // 专属 registry（share_registry=false 时使用）
export const VIEW_DIR = AGENT_PROFILE.viewDir;
export const CONFIG_DIR = AGENT_PROFILE.configDir;
export const CONFIG_PATH = join(CONFIG_DIR, 'config.toml');
export const LOCK_PATH = join(CONFIG_DIR, '.skills.lock');
export const HARNESS_LOCK_PATH = join(CONFIG_DIR, 'harness.lock');
export const PROJECT_VIEW_NAME = AGENT_PROFILE.projectViewName;
export const SKILL_MARKER = AGENT_PROFILE.skillMarker;
export const SHARED_REGISTRY_DIR = join(homedir(), '.skills-registry');

export function projectConfigPath(projectRoot: string): string {
  return join(projectRoot, '.skills.toml');
}

export function projectViewDir(projectRoot: string): string {
  return join(projectRoot, PROJECT_VIEW_NAME, 'skills');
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
// - share_registry 默认开启（true）→ 全部 agent 共用 SHARED_REGISTRY_DIR；
// - 显式 share_registry = false → 退回当前 agent 的专属 REGISTRY_DIR。
export function resolveRegistryDir(cfg?: SkillsConfig): string {
  const c = cfg ?? loadConfig();
  return c.share_registry === false ? REGISTRY_DIR : SHARED_REGISTRY_DIR;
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

export function loadConfig(path: string = CONFIG_PATH): SkillsConfig {
  if (!existsSync(path)) return defaultConfig();
  const parsed = parse(readFileSync(path, 'utf8')) as Record<string, any>;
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
    link: parsed.link === 'copy' ? 'copy' : 'symlink',
    share_registry: parsed.share_registry !== false,
    scenes,
    active_harness: parsed.active_harness ? String(parsed.active_harness) : undefined,
    mcp: parseMcp(parsed),
    harnesses: parseHarnesses(parsed),
  };
}

// TOML 基础字符串转义（用于手工拼写 inline 内容）
function tomlStr(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
}

// TOML inline table（如 env = { A = "b" }）
function inlineTable(map: Record<string, string>): string {
  const parts = Object.entries(map).map(([k, v]) => `${k} = "${tomlStr(v)}"`);
  return `{ ${parts.join(', ')} }`;
}

function quoteList(items: string[]): string {
  return `[${items.map((s) => `"${tomlStr(s)}"`).join(', ')}]`;
}

export function saveConfig(cfg: SkillsConfig, path: string = CONFIG_PATH): void {
  mkdirSync(dirname(path), { recursive: true });
  const lines: string[] = [
    `active_scene = "${cfg.active_scene}"`,
    `mode = "${cfg.mode}"`,
    `link = "${cfg.link}"`,
    `share_registry = ${cfg.share_registry}`,
  ];
  if (cfg.active_harness) lines.push(`active_harness = "${cfg.active_harness}"`);
  lines.push('');
  for (const [name, scene] of Object.entries(cfg.scenes)) {
    lines.push(`[scenes.${name}]`);
    lines.push(`global = [${scene.global.map((s) => `"${tomlStr(s)}"`).join(', ')}]`);
    lines.push('');
  }
  for (const def of Object.values(cfg.mcp ?? {})) {
    lines.push('[[mcp]]');
    lines.push(`name = "${def.name}"`);
    lines.push(`type = "${def.type}"`);
    if (def.command) lines.push(`command = "${tomlStr(def.command)}"`);
    if (def.args?.length) lines.push(`args = ${quoteList(def.args)}`);
    if (def.env && Object.keys(def.env).length) lines.push(`env = ${inlineTable(def.env)}`);
    if (def.url) lines.push(`url = "${tomlStr(def.url)}"`);
    if (def.headers && Object.keys(def.headers).length) lines.push(`headers = ${inlineTable(def.headers)}`);
    if (def.description) lines.push(`description = "${tomlStr(def.description)}"`);
    lines.push('');
  }
  for (const [name, h] of Object.entries(cfg.harnesses ?? {})) {
    lines.push(`[harness.${name}]`);
    lines.push(`scene = "${h.scene}"`);
    lines.push(`mcp = ${quoteList(h.mcp)}`);
    if (h.model) lines.push(`model = "${tomlStr(h.model)}"`);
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
  const parsed = parse(readFileSync(path, 'utf8')) as Record<string, any>;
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
    scenes,
  };
}

export function saveProjectConfig(projectRoot: string, cfg: ProjectConfig): void {
  mkdirSync(projectRoot, { recursive: true });
  const path = projectConfigPath(projectRoot);
  const lines: string[] = [];
  if (cfg.name) lines.push(`name = "${cfg.name}"`);
  lines.push(`inherit_global = ${cfg.inherit_global}`, '');
  for (const [name, scene] of Object.entries(cfg.scenes)) {
    lines.push(`[scenes.${name}]`);
    lines.push(`project = [${scene.project.map((s) => `"${s}"`).join(', ')}]`);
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

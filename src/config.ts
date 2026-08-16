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
import type { LinkMode, Mode } from './types.js';

export interface Scene {
  global: string[];
}

export interface SkillsConfig {
  active_scene: string;
  mode: Mode;
  link: LinkMode;
  share_registry: boolean; // 默认 true：所有 agent 共享一个 registry
  scenes: Record<string, Scene>;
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

export function loadConfig(): SkillsConfig {
  if (!existsSync(CONFIG_PATH)) return defaultConfig();
  const parsed = parse(readFileSync(CONFIG_PATH, 'utf8')) as Record<string, any>;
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
  };
}

export function saveConfig(cfg: SkillsConfig): void {
  mkdirSync(CONFIG_DIR, { recursive: true });
  const lines: string[] = [
    `active_scene = "${cfg.active_scene}"`,
    `mode = "${cfg.mode}"`,
    `link = "${cfg.link}"`,
    `share_registry = ${cfg.share_registry}`,
    '',
  ];
  for (const [name, scene] of Object.entries(cfg.scenes)) {
    lines.push(`[scenes.${name}]`);
    lines.push(`global = [${scene.global.map((s) => `"${s}"`).join(', ')}]`);
    lines.push('');
  }
  writeFileSync(CONFIG_PATH, lines.join('\n'));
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

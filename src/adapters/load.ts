// 适配描述的加载与派生：内置描述 + agents.toml 自定义描述 → AgentAdapter；
// AgentAdapter → 旧形态 AgentProfile（toLegacyProfile，输出须与改造前逐字段一致）。
//
// 本模块只依赖 node、smol-toml 与 adapters/*，不得依赖 config.ts / sdk/*
// （见 test/agent-resolve-boundary.test.ts），保证 Agent 的选择可以发生在这些模块求值之前。

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { BUILTIN_ADAPTERS } from './builtin/index.js';
import type {
  AgentAdapter,
  AgentProfile,
  Evidence,
  ModelConfig,
  ModelConfigShape,
  ViewFormat,
} from './schema.js';

// 展开开头的 ~；用 join 规范分隔符，避免 Windows 上出现 C:\Users\x/.claude 这类混用路径。
export function expandHome(s: string, home: string): string {
  return s === '~' || s.startsWith('~/') || s.startsWith('~\\') ? join(home, s.slice(1)) : s;
}

export function agentsTomlPath(home: string): string {
  return join(home, '.config', 'skills', 'agents.toml');
}

const USER_EVIDENCE: Evidence = { level: 'unverified', source: 'agents.toml（用户自定义）' };

// agents.toml 格式见 README 与 docs/RFC-multi-agent-extension.md；现有键含义不变，新增键全部可省略。
export function loadUserAdapters(home: string): AgentAdapter[] {
  const file = agentsTomlPath(home);
  if (!existsSync(file)) return [];
  try {
    const parsed = parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    const list = Array.isArray(parsed.agents) ? parsed.agents : [];
    return list
      .map((raw): AgentAdapter | undefined => {
        const r = (raw ?? {}) as Record<string, unknown>;
        const name = String(r.name ?? '').trim();
        if (!name) return undefined;
        const fmt = String(r.view_format ?? 'native');
        const ls = String(r.link_style ?? 'dir');
        const modelKind = String(r.model_kind ?? '');
        const modelShape = String(r.model_shape ?? 'none');
        const adapter: AgentAdapter = {
          name,
          aliases: Array.isArray(r.aliases) ? r.aliases.map(String) : [],
          displayName: name,
          paths: {
            registryDir: String(r.registry_dir ?? `~/.${name}/skills-registry`),
            configDir: String(r.config_dir ?? `~/.config/skills-${name}`),
          },
          detect: { executables: [] },
          skills: {
            user: String(r.view_dir ?? `~/.${name}/skills`),
            projectViewName: String(r.project_view_name ?? `.${name}`),
            marker: String(r.skill_marker ?? 'SKILL.md'),
            viewFormat: (['native', 'projection', 'concat'] as ViewFormat[]).includes(fmt as ViewFormat)
              ? (fmt as ViewFormat)
              : 'native',
            link: { style: ls === 'contents' ? 'contents' : 'dir', auto: {} },
          },
          evidence: { skills: USER_EVIDENCE, detect: USER_EVIDENCE, link: USER_EVIDENCE },
        };
        if (r.mcp_project || r.mcp_user) {
          adapter.mcp = {
            project: String(r.mcp_project ?? '.mcp.json'),
            user: String(r.mcp_user ?? `~/.${name}/.mcp.json`),
            format: 'json',
            writer: 'json',
          };
          adapter.evidence.mcp = USER_EVIDENCE;
        }
        if (modelKind === 'file' || modelKind === 'ui-only') {
          adapter.model = {
            kind: modelKind,
            shape: (['codebuddy-models', 'claude-settings', 'none'] as ModelConfigShape[]).includes(
              modelShape as ModelConfigShape,
            )
              ? (modelShape as ModelConfigShape)
              : 'none',
            project: r.model_path ? String(r.model_path) : undefined,
            user: r.model_file ? String(r.model_file) : undefined,
            field: r.model_field ? String(r.model_field) : undefined,
          };
          adapter.evidence.model = USER_EVIDENCE;
        }
        return adapter;
      })
      .filter((x): x is AgentAdapter => Boolean(x));
  } catch {
    return [];
  }
}

// 未知 agent 的兜底：沿用旧模板推导（~/.<name>/skills 等），保持向后兼容。
export function templateAdapter(name: string): AgentAdapter {
  return {
    name,
    aliases: [],
    displayName: name,
    paths: { registryDir: `~/.${name}/skills-registry`, configDir: `~/.config/skills-${name}` },
    detect: { executables: [] },
    skills: {
      user: `~/.${name}/skills`,
      projectViewName: `.${name}`,
      marker: 'SKILL.md',
      viewFormat: 'native',
      link: { style: 'dir', auto: {} },
    },
    evidence: {
      skills: { level: 'unverified', source: '旧模板推导（未在 agents.toml 中声明）' },
    },
  };
}

// 描述 → 旧形态 profile。home 用于展开 ~。
export function toLegacyProfile(a: AgentAdapter, home: string): AgentProfile {
  const p = (s: string): string => expandHome(s, home);
  const mcpConfigPaths =
    a.mcp && (a.mcp.writer === 'json' || a.mcp.writer === 'toml') ? { project: p(a.mcp.project), user: p(a.mcp.user) } : undefined;
  let modelConfig: ModelConfig | undefined;
  if (a.model && (a.model.kind === 'file' || a.model.kind === 'ui-only')) {
    modelConfig = {
      kind: a.model.kind,
      shape: a.model.shape,
      path: a.model.project,
      filePath: a.model.user ? p(a.model.user) : undefined,
      field: a.model.field,
    };
  }
  return {
    name: a.name,
    registryDir: p(a.paths.registryDir),
    viewDir: p(a.skills.user),
    configDir: p(a.paths.configDir),
    projectViewName: a.skills.projectViewName,
    skillMarker: a.skills.marker,
    viewFormat: a.skills.viewFormat,
    linkStyle: a.skills.link.style,
    aliases: a.aliases,
    mcpConfigPaths,
    modelConfig,
  };
}

// ---- 用户声明的路径（scene-model 任务 7.2：agent set-path）----
// agents.toml 的 [overrides.<agent>] 表只覆盖技能目录、MCP 文件、模型文件三个路径，其余取值仍来自
// 用户描述或内置描述（[[agents]] 条目会整体替换内置描述，set-path 不用它，以免丢掉别名、检测规则等）。
export const PATH_FACETS = ['skills', 'mcp', 'model'] as const;
export type PathFacet = (typeof PATH_FACETS)[number];
const DECLARED: Evidence = { level: 'unverified', source: 'agents.toml 的 [overrides]', note: '用户声明' };

export function loadPathOverrides(home: string): Record<string, Partial<Record<PathFacet, string>>> {
  const file = agentsTomlPath(home);
  if (!existsSync(file)) return {};
  try {
    const o = (parse(readFileSync(file, 'utf8')) as Record<string, unknown>).overrides;
    if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
    const out: Record<string, Partial<Record<PathFacet, string>>> = {};
    for (const [agent, v] of Object.entries(o as Record<string, unknown>)) {
      if (!v || typeof v !== 'object') continue;
      const e: Partial<Record<PathFacet, string>> = {};
      for (const f of PATH_FACETS) if (typeof (v as Record<string, unknown>)[f] === 'string') e[f] = (v as Record<string, string>)[f];
      out[agent.toLowerCase()] = e;
    }
    return out;
  } catch {
    return {};
  }
}

function withPaths(a: AgentAdapter, o: Partial<Record<PathFacet, string>> | undefined): AgentAdapter {
  if (!o || !Object.keys(o).length) return a;
  const c = structuredClone(a);
  if (o.skills) {
    c.skills.user = o.skills;
    c.evidence.skills = DECLARED;
  }
  if (o.mcp) {
    c.mcp = c.mcp ? { ...c.mcp, user: o.mcp } : { project: '.mcp.json', user: o.mcp, format: 'json', writer: 'json' };
    c.evidence.mcp = DECLARED;
  }
  if (o.model && c.model?.kind === 'file') {
    c.model = { ...c.model, user: o.model };
    c.evidence.model = DECLARED;
  }
  return c;
}

// 用户 > 内置 > 模板。同名（含别名、不区分大小写）时用户描述覆盖内置。再套上用户声明的路径。
export function resolveAdapter(name: string, home: string): AgentAdapter {
  const lower = name.toLowerCase();
  const hit = [...loadUserAdapters(home), ...BUILTIN_ADAPTERS].find(
    (x) => x.name.toLowerCase() === lower || x.aliases.some((al) => al.toLowerCase() === lower),
  );
  const a = hit ?? templateAdapter(lower);
  return withPaths(a, loadPathOverrides(home)[a.name.toLowerCase()]);
}

// 按名字解析旧的 AgentProfile 形态（用户 > 内置 > 模板），home 由调用方给出。
export function profileFor(name: string, home: string): AgentProfile {
  return toLegacyProfile(resolveAdapter(name, home), home);
}

// 全部已知描述（用户 + 内置，用户覆盖同名内置）。
export function allAdapters(home: string): AgentAdapter[] {
  const user = loadUserAdapters(home);
  const userNames = new Set(user.map((x) => x.name));
  const paths = loadPathOverrides(home);
  return [...user, ...BUILTIN_ADAPTERS.filter((x) => !userNames.has(x.name))].map((a) => withPaths(a, paths[a.name.toLowerCase()]));
}

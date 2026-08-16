// Agent Profile：把 agent 从「字符串前缀」升级为「描述符表」。
//
// 每个 profile 描述一种编码工具的技能落地约定：路径、受管技能判定文件、
// 视图格式。内置常见工具（A 档原生 SKILL.md 同构），用户可通过
// ~/.config/skills/agents.toml 注册自定义 agent（同名覆盖内置）。
//
// 本模块只依赖 node + smol-toml，不依赖 config.ts，保证在 ESM 求值顺序上
// 先于 config.ts 执行（agent.ts -> profiles.ts -> config.ts）。

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'smol-toml';

export type ViewFormat = 'native' | 'projection' | 'concat';

export interface AgentProfile {
  name: string; // claude-code, codex, gemini, trae, copilot...
  registryDir: string; // 真源目录（share_registry=false 时的专属 registry）
  viewDir: string; // 全局视图目录
  configDir: string; // 配置文件目录（含 config.toml 与 lock）
  projectViewName: string; // 项目视图目录名（如 .claude, .codex, .trae）
  skillMarker: string; // 受管技能判定文件，默认 "SKILL.md"
  viewFormat: ViewFormat; // 物化策略
  // 目录级 symlink 的落地方式：
  //  - 'dir'：整个技能目录 symlink（pnpm 式，要求消费方跟随目录 symlink）
  //  - 'contents'：真实目录 + 内部分文件 symlink（兼容不跟随目录 symlink 的工具，如 Claude Code）
  linkStyle: 'dir' | 'contents';
  aliases: string[]; // 如 "claude" -> "claude-code"
}

const home = homedir();
const p = (s: string): string => s.replace(/^~/, home);

function b(
  name: string,
  view: string,
  projView: string,
  cfgDir: string,
  aliases: string[] = [],
  linkStyle: 'dir' | 'contents' = 'dir',
): AgentProfile {
  return {
    name,
    registryDir: p(`~/.${name}/skills-registry`),
    viewDir: p(view),
    configDir: p(cfgDir),
    projectViewName: projView,
    skillMarker: 'SKILL.md',
    viewFormat: 'native',
    linkStyle,
    aliases,
  };
}

// 内置 profile 表。cursor/windsurf（.mdc 规则模型）已决策本期不做，未内置；
// 确有需要时用户可通过 agents.toml 自定义（view_format = "projection"）。
//
// linkStyle 说明：workbuddy/codebuddy 经实测可跟随目录级 symlink，沿用 'dir'；
// 其余外部工具（claude-code/codex/gemini/copilot/trae）采用 'contents' 模式，
// 因 Claude Code 等不跟随 ~/.claude/skills 下的目录级 symlink（见 GitHub #37590/#25367）。
const BUILTIN: AgentProfile[] = [
  b('workbuddy', '~/.workbuddy/skills', '.workbuddy', '~/.config/skills'),
  b('codebuddy', '~/.codebuddy/skills', '.codebuddy', '~/.config/skills-codebuddy'),
  b('claude-code', '~/.claude/skills', '.claude', '~/.config/skills-claude-code', ['claude'], 'contents'),
  b('codex', '~/.codex/skills', '.codex', '~/.config/skills-codex', [], 'contents'),
  b('gemini', '~/.gemini/skills', '.gemini', '~/.config/skills-gemini', [], 'contents'),
  b('copilot', '~/.agents/skills', '.agents', '~/.config/skills-copilot', [], 'contents'),
  b('trae', '~/.traecli/skills', '.trae', '~/.config/skills-trae', [], 'contents'),
];

export const AGENTS_TOML_PATH = join(home, '.config', 'skills', 'agents.toml');

// agents.toml 格式：
//   [[agents]]
//   name = "my-agent"
//   view_dir = "~/.my-agent/skills"
//   project_view_name = ".my-agent"
//   skill_marker = "SKILL.md"
//   view_format = "native"
//   link_style = "contents"   # 可选：dir（默认）| contents
//   aliases = ["my"]
function loadUserProfiles(): AgentProfile[] {
  if (!existsSync(AGENTS_TOML_PATH)) return [];
  try {
    const parsed = parse(readFileSync(AGENTS_TOML_PATH, 'utf8')) as Record<string, unknown>;
    const list = Array.isArray(parsed.agents) ? parsed.agents : [];
    return list
      .map((raw): AgentProfile | undefined => {
        const r = (raw ?? {}) as Record<string, unknown>;
        const name = String(r.name ?? '').trim();
        if (!name) return undefined;
        const fmt = String(r.view_format ?? 'native');
        const ls = String(r.link_style ?? 'dir');
        return {
          name,
          registryDir: p(String(r.registry_dir ?? `~/.${name}/skills-registry`)),
          viewDir: p(String(r.view_dir ?? `~/.${name}/skills`)),
          configDir: p(String(r.config_dir ?? `~/.config/skills-${name}`)),
          projectViewName: String(r.project_view_name ?? `.${name}`),
          skillMarker: String(r.skill_marker ?? 'SKILL.md'),
          viewFormat: (['native', 'projection', 'concat'] as ViewFormat[]).includes(fmt as ViewFormat)
            ? (fmt as ViewFormat)
            : 'native',
          linkStyle: ls === 'contents' ? 'contents' : 'dir',
          aliases: Array.isArray(r.aliases) ? r.aliases.map(String) : [],
        };
      })
      .filter((x): x is AgentProfile => Boolean(x));
  } catch {
    return [];
  }
}

// 未知 agent 的兜底：沿用旧模板推导（~/.<name>/skills 等），保持向后兼容。
function templateProfile(name: string): AgentProfile {
  return {
    name,
    registryDir: p(`~/.${name}/skills-registry`),
    viewDir: p(`~/.${name}/skills`),
    configDir: p(`~/.config/skills-${name}`),
    projectViewName: `.${name}`,
    skillMarker: 'SKILL.md',
    viewFormat: 'native',
    linkStyle: 'dir',
    aliases: [],
  };
}

const USER: AgentProfile[] = loadUserProfiles();

// 按名字/alias 解析 profile：用户定义 > 内置 > 模板推导。
export function resolveProfile(name: string): AgentProfile {
  const lower = name.toLowerCase();
  const hit = [...USER, ...BUILTIN].find(
    (x) => x.name === lower || x.aliases.some((a) => a.toLowerCase() === lower),
  );
  return hit ?? templateProfile(lower);
}

// 全部已知 agent（用户 + 内置，用户覆盖同名内置），用于 help / doctor 提示。
export function allProfiles(): AgentProfile[] {
  const userNames = new Set(USER.map((x) => x.name));
  return [...USER, ...BUILTIN.filter((x) => !userNames.has(x.name))];
}

export const KNOWN_AGENT_NAMES: string[] = allProfiles().map((x) => x.name);

// agent list 与 agent set-path（scene-model design D10，任务 7.2；规格 agent-adapters）。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parse } from 'smol-toml';
import { detectAdapters } from '../adapters/detect.js';
import { PATH_FACETS, agentsTomlPath, allAdapters, resolveAdapter, toLegacyProfile } from '../adapters/load.js';
import type { AgentAdapter } from '../adapters/schema.js';
import { agentSettings, readAgentConfig } from '../scenes/agent-config.js';
import { defaultPreset } from '../scenes/tiers.js';
import { tomlHeader, tomlKey, tomlString } from '../scenes/toml.js';
import { readWorkbench, workbenchPath } from '../scenes/workbench.js';
import type { AgentContext } from '../sdk/context.js';

export type FacetSupport = 'write' | 'declared' | 'absent';

export interface AgentListEntry {
  name: string;
  detected: boolean;
  configured: boolean; // config.toml 存在
  viewDir: string;
  mcp?: { file: string; format: string };
  model?: { kind: string; shape?: string; file?: string };
  facets: { skills: FacetSupport; mcp: FacetSupport; model: FacetSupport };
  tierPreset: string;
  skipped: boolean; // 迁移时被 --skip-agent 排除
}

export interface AgentListResult {
  agents: AgentListEntry[];
}

// 面支持由现有描述推导：mcp.writer 为 json/toml 才可写；模型为文件且形状已知才可写。
function facets(a: AgentAdapter): AgentListEntry['facets'] {
  const mcp: FacetSupport = !a.mcp ? 'absent' : a.mcp.writer === 'json' || a.mcp.writer === 'toml' ? 'write' : 'declared';
  const model: FacetSupport = !a.model ? 'absent' : a.model.kind === 'file' && a.model.shape !== 'none' ? 'write' : 'declared';
  return { skills: 'write', mcp, model };
}

export function agentList(ctx: AgentContext): AgentListResult {
  const adapters = allAdapters(ctx.home);
  const detected = new Set(
    detectAdapters(adapters, { home: ctx.home, platform: ctx.platform, env: ctx.env })
      .filter((d) => d.installed)
      .map((d) => d.name),
  );
  let skipped: string[] = [];
  try {
    skipped = readWorkbench(workbenchPath(ctx.home))?.skippedAgents ?? [];
  } catch {
    skipped = []; // 共享场景文件损坏由 doctor 报告
  }
  return {
    agents: adapters.map((a) => {
      const p = toLegacyProfile(a, ctx.home);
      const configFile = join(p.configDir, 'config.toml');
      let preset: string | undefined;
      try {
        preset = agentSettings(readAgentConfig(configFile)).tier_preset;
      } catch {
        preset = undefined;
      }
      return {
        name: a.name,
        detected: detected.has(a.name),
        configured: existsSync(configFile),
        viewDir: p.viewDir,
        ...(a.mcp ? { mcp: { file: p.mcpConfigPaths?.user ?? a.mcp.user, format: a.mcp.format } } : {}),
        ...(a.model ? { model: { kind: a.model.kind, ...(a.model.shape ? { shape: a.model.shape } : {}), ...(p.modelConfig?.filePath ? { file: p.modelConfig.filePath } : {}) } } : {}),
        facets: facets(a),
        tierPreset: preset || defaultPreset(a.name),
        skipped: skipped.includes(a.name),
      };
    }),
  };
}

export type SetAgentPathResult =
  | { status: 'ok'; agent: string; facet: string; path: string; file: string }
  | { status: 'unsupported-facet'; agent: string; facet: string; reason: string }
  | { status: 'agents-toml-invalid'; file: string; reason: string };

// 只改 [overrides.<agent>] 里这一个键，文件其余文本（含注释与 [[agents]] 条目）保持不变。
function editOverride(text: string, agent: string, facet: string, value: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.length ? text.split(/\r?\n/) : [];
  const header = tomlHeader(['overrides', agent]);
  const line = `${tomlKey(facet)} = ${tomlString(value)}`;
  const start = lines.findIndex((l) => l.trim() === header);
  if (start < 0) {
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    return [...lines, ...(lines.length ? [''] : []), header, line, ''].join(eol);
  }
  let end = lines.findIndex((l, i) => i > start && /^\s*\[/.test(l));
  if (end < 0) end = lines.length;
  const keyRe = new RegExp(`^\\s*(${facet}|"${facet}")\\s*=`);
  const at = lines.findIndex((l, i) => i > start && i < end && keyRe.test(l));
  if (at >= 0) lines[at] = line;
  else lines.splice(start + 1, 0, line);
  return lines.join(eol);
}

export function setAgentPath(ctx: AgentContext, agent: string, facet: string, path: string): SetAgentPathResult {
  const a = resolveAdapter(agent, ctx.home);
  const name = a.name;
  if (!(PATH_FACETS as readonly string[]).includes(facet)) {
    return { status: 'unsupported-facet', agent: name, facet, reason: `只支持 ${PATH_FACETS.join('、')} 三个面的路径` };
  }
  if (facet === 'model' && a.model?.kind !== 'file') {
    return { status: 'unsupported-facet', agent: name, facet, reason: `${name} 的模型不写文件（${a.model?.kind ?? '未声明'}），无法设置模型文件路径` };
  }
  if (facet === 'mcp' && a.mcp && a.mcp.writer !== 'json' && a.mcp.writer !== 'toml') {
    return { status: 'unsupported-facet', agent: name, facet, reason: `${name} 的 MCP 是 ${a.mcp.format} 格式，不支持写入` };
  }
  const file = agentsTomlPath(ctx.home);
  const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
  try {
    parse(before);
  } catch (e) {
    return { status: 'agents-toml-invalid', file, reason: e instanceof Error ? e.message.split('\n')[0] : String(e) };
  }
  const next = editOverride(before, name, facet, path);
  let ok = false;
  try {
    ok = (parse(next) as any).overrides?.[name]?.[facet] === path;
  } catch {
    ok = false;
  }
  if (!ok) return { status: 'agents-toml-invalid', file, reason: `无法安全改写 [overrides.${name}]，未写入` };
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp.${process.pid}`;
  writeFileSync(tmp, next);
  renameSync(tmp, file);
  return { status: 'ok', agent: name, facet, path, file };
}

// MCP 定义增删的共享服务（D3、D7）。只读写配置，不输出文字；入口负责参数解析与渲染。
// 重复名的返回结构由入口映射：CLI 输出错误，桌面端保持 { ok: true, data: { error } }（C0 固定）。
// scene-model（任务 5.2）：共享场景文件存在时，定义库在 workbench.toml，所有 Agent 共用；不存在时（C3–C5）沿用各 Agent 的配置。
import { existsSync } from 'node:fs';
import type { AgentContext } from '../sdk/context.js';
import { mutateSceneModel } from '../scenes/model-write.js';
import { readWorkbench, workbenchPath } from '../scenes/workbench.js';
import type { McpLibraryDef } from '../scenes/workbench.js';
import type { MCPDefinition } from '../types.js';
import { readConfig, writeConfig } from './context.js';
import { migrationGate } from './migration.js';
import { legacyWrites } from './subscriptions.js';

const shared = (ctx: AgentContext) => existsSync(workbenchPath(ctx.home));
// scene-model（任务 7.8）：写入先过触发表，需要时自动迁移，之后定义库在共享场景文件里
// SKILLS_LEGACY_WRITES（测试用）沿用旧配置；SKILLS_NO_MIGRATE 时写入返回 migration-required
function sharedFor(ctx: AgentContext, command: string): boolean | 'migration-required' {
  if (legacyWrites(ctx)) return false;
  if (migrationGate(ctx, command).status === 'migration-required') return 'migration-required';
  return shared(ctx);
}
const env = (ctx: AgentContext) => ({ home: ctx.home, env: ctx.env, platform: ctx.platform });

function library(ctx: AgentContext): Record<string, McpLibraryDef> {
  return shared(ctx) ? (readWorkbench(workbenchPath(ctx.home))?.mcp ?? {}) : (readConfig(ctx).mcp ?? {});
}

export function hasDefinition(ctx: AgentContext, name: string): boolean {
  return Boolean(library(ctx)[name]);
}

export interface McpListEntry {
  name: string;
  type: MCPDefinition['type'];
  // 列表显示用的摘要：remote 为 url，stdio 为“命令 参数…”
  detail: string;
  def: McpLibraryDef;
  serverName?: string; // 与库名不同时给出（投影键）
}

export function listDefinitions(ctx: AgentContext): McpListEntry[] {
  return Object.values(library(ctx)).map((d) => ({
    name: d.name,
    type: d.type,
    detail: d.type === 'remote' ? d.url ?? '' : `${d.command ?? ''} ${(d.args ?? []).join(' ')}`.trim(),
    def: d,
    ...(d.server_name && d.server_name !== d.name ? { serverName: d.server_name } : {}),
  }));
}

export type AddDefinitionResult = { status: 'duplicate' } | { status: 'ok'; def: MCPDefinition } | { status: 'migration-required' };

export function addDefinition(ctx: AgentContext, def: McpLibraryDef): AddDefinitionResult {
  const where = sharedFor(ctx, 'mcp add');
  if (where === 'migration-required') return { status: where };
  if (where) {
    return mutateSceneModel(env(ctx), (m) => {
      if (m.workbench.mcp[def.name]) return { status: 'duplicate' as const };
      m.workbench.mcp[def.name] = def;
      return { status: 'ok' as const, def };
    });
  }
  const cfg = readConfig(ctx);
  cfg.mcp = cfg.mcp ?? {};
  if (cfg.mcp[def.name]) return { status: 'duplicate' };
  cfg.mcp[def.name] = def;
  writeConfig(ctx, cfg);
  return { status: 'ok', def };
}

// 引用：共享场景定义与各 Agent 的覆盖
export interface McpReference {
  scene: string;
  agent?: string; // 有值时为该 Agent 覆盖里的引用
}

export type RemoveDefinitionResult =
  | { status: 'missing' }
  | { status: 'referenced'; references: McpReference[] }
  | { status: 'ok'; removedReferences?: McpReference[] }
  | { status: 'migration-required' };

export function removeDefinition(ctx: AgentContext, name: string, opts: { force?: boolean } = {}): RemoveDefinitionResult {
  const where = sharedFor(ctx, 'mcp remove');
  if (where === 'migration-required') return { status: where };
  if (where) {
    return mutateSceneModel(env(ctx), (m) => {
      if (!m.workbench.mcp[name]) return { status: 'missing' as const };
      const refs: McpReference[] = [];
      for (const [scene, def] of Object.entries(m.workbench.scenes)) if (def.mcp.includes(name)) refs.push({ scene });
      for (const a of Object.values(m.agents)) {
        for (const [scene, o] of Object.entries(a.config.overrides)) if (o.mcp?.includes(name)) refs.push({ scene, agent: a.agent });
      }
      if (refs.length && !opts.force) return { status: 'referenced' as const, references: refs };
      delete m.workbench.mcp[name];
      for (const def of Object.values(m.workbench.scenes)) def.mcp = def.mcp.filter((x) => x !== name);
      for (const a of Object.values(m.agents)) {
        for (const o of Object.values(a.config.overrides)) if (o.mcp) o.mcp = o.mcp.filter((x) => x !== name);
      }
      return { status: 'ok' as const, ...(refs.length ? { removedReferences: refs } : {}) };
    });
  }
  const cfg = readConfig(ctx);
  if (!cfg.mcp?.[name]) return { status: 'missing' };
  delete cfg.mcp[name];
  writeConfig(ctx, cfg);
  return { status: 'ok' };
}

// mcp edit：只改给出的字段（需要共享定义库）
export type EditPatch = Partial<Omit<McpLibraryDef, 'name'>>;
export type EditDefinitionResult = { status: 'migration-required' } | { status: 'missing' } | { status: 'ok'; def: McpLibraryDef };

export function editDefinition(ctx: AgentContext, name: string, patch: EditPatch): EditDefinitionResult {
  if (sharedFor(ctx, 'mcp edit') !== true) return { status: 'migration-required' };
  return mutateSceneModel(env(ctx), (m) => {
    const cur = m.workbench.mcp[name];
    if (!cur) return { status: 'missing' as const };
    const next: McpLibraryDef = { ...cur };
    for (const [k, v] of Object.entries(patch)) if (v !== undefined) (next as unknown as Record<string, unknown>)[k] = v;
    m.workbench.mcp[name] = next;
    return { status: 'ok' as const, def: next };
  });
}

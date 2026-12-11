// MCP 定义增删的共享服务（D3、D7）。只读写配置，不输出文字；入口负责参数解析与渲染。
// 重复名的返回结构由入口映射：CLI 输出错误，桌面端保持 { ok: true, data: { error } }（C0 固定）。
import type { AgentContext } from '../sdk/context.js';
import type { MCPDefinition } from '../types.js';
import { readConfig, writeConfig } from './context.js';

export function hasDefinition(ctx: AgentContext, name: string): boolean {
  return Boolean(readConfig(ctx).mcp?.[name]);
}

export interface McpListEntry {
  name: string;
  type: MCPDefinition['type'];
  // 列表显示用的摘要：remote 为 url，stdio 为“命令 参数…”
  detail: string;
  def: MCPDefinition;
}

export function listDefinitions(ctx: AgentContext): McpListEntry[] {
  return Object.values(readConfig(ctx).mcp ?? {}).map((d) => ({
    name: d.name,
    type: d.type,
    detail: d.type === 'remote' ? d.url ?? '' : `${d.command ?? ''} ${(d.args ?? []).join(' ')}`.trim(),
    def: d,
  }));
}

export type AddDefinitionResult = { status: 'duplicate' } | { status: 'ok'; def: MCPDefinition };

export function addDefinition(ctx: AgentContext, def: MCPDefinition): AddDefinitionResult {
  const cfg = readConfig(ctx);
  cfg.mcp = cfg.mcp ?? {};
  if (cfg.mcp[def.name]) return { status: 'duplicate' };
  cfg.mcp[def.name] = def;
  writeConfig(ctx, cfg);
  return { status: 'ok', def };
}

export type RemoveDefinitionResult = { status: 'missing' } | { status: 'ok' };

export function removeDefinition(ctx: AgentContext, name: string): RemoveDefinitionResult {
  const cfg = readConfig(ctx);
  if (!cfg.mcp?.[name]) return { status: 'missing' };
  delete cfg.mcp[name];
  writeConfig(ctx, cfg);
  return { status: 'ok' };
}

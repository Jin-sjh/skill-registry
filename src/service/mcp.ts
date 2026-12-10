// MCP 定义增删的共享服务（D3、D7）。只读写配置，不输出文字；入口负责参数解析与渲染。
// 重复名的返回结构由入口映射：CLI 输出错误，桌面端保持 { ok: true, data: { error } }（C0 固定）。
// 迁移期：C3 改为接收 AgentContext 后不再引用兼容层
import { loadConfig, saveConfig } from '../legacy/compat.js';
import type { MCPDefinition } from '../types.js';

export function hasDefinition(name: string): boolean {
  return Boolean(loadConfig().mcp?.[name]);
}

export type AddDefinitionResult = { status: 'duplicate' } | { status: 'ok'; def: MCPDefinition };

export function addDefinition(def: MCPDefinition): AddDefinitionResult {
  const cfg = loadConfig();
  cfg.mcp = cfg.mcp ?? {};
  if (cfg.mcp[def.name]) return { status: 'duplicate' };
  cfg.mcp[def.name] = def;
  saveConfig(cfg);
  return { status: 'ok', def };
}

export type RemoveDefinitionResult = { status: 'missing' } | { status: 'ok' };

export function removeDefinition(name: string): RemoveDefinitionResult {
  const cfg = loadConfig();
  if (!cfg.mcp?.[name]) return { status: 'missing' };
  delete cfg.mcp[name];
  saveConfig(cfg);
  return { status: 'ok' };
}

// config 与 agent 命令的文字输出（scene-model 任务 7.2）。
import type { AgentListResult, ConfigGetResult, ConfigSetResult, SetAgentPathResult } from '../../sdk/index.js';
import { err, log } from './io.js';

const show = (v: string | boolean | null): string => (v === null ? '（未设置）' : String(v));

export function renderConfigGet(r: ConfigGetResult): void {
  if (r.status === 'unknown-key') {
    err(`未知的键：${r.key}（可用：${r.keys.join('、')}）`);
    return;
  }
  if ('values' in r) {
    for (const [k, v] of Object.entries(r.values)) log(`${k} = ${show(v)}`);
    return;
  }
  log(show(r.value));
}

export function renderConfigSet(r: ConfigSetResult): void {
  switch (r.status) {
    case 'ok':
      log(`已设置 ${r.key} = ${show(r.value)}`);
      return;
    case 'unknown-key':
      err(`未知的键：${r.key}（可用：${r.keys.join('、')}）`);
      return;
    case 'invalid-value':
      err(`${r.key} 的值不合法：${JSON.stringify(r.value)}（应为 ${r.expected}）`);
      return;
    case 'unknown-preset':
      err(`预设 ${r.preset} 不存在（可用：${r.presets.join('、')}）。新建预设：skills config set tiers.${r.preset}.<档位> <模型>`);
      return;
    case 'migration-required':
      err('配置尚未迁移到场景模型：先运行 skills migrate 预览，skills migrate --apply 执行。');
  }
}

const FACET: Record<string, string> = { write: '可写', declared: '只声明', absent: '无' };

export function renderAgentList(r: AgentListResult): void {
  for (const a of r.agents) {
    const flags = [a.detected ? '已检测到' : '未检测到', a.configured ? '已配置' : '未配置', a.skipped ? '迁移时被排除' : ''].filter(Boolean);
    log(`${a.name}  ${flags.join(' · ')}`);
    log(`  视图：${a.viewDir}`);
    log(`  MCP：${a.mcp ? `${a.mcp.file}（${a.mcp.format}）` : '无'}`);
    log(`  模型：${a.model ? (a.model.file ? `${a.model.file}（${a.model.shape}）` : a.model.kind) : '无'}`);
    log(`  面支持：技能 ${FACET[a.facets.skills]} · MCP ${FACET[a.facets.mcp]} · 模型 ${FACET[a.facets.model]}；档位预设 ${a.tierPreset}`);
  }
}

export function renderSetAgentPath(r: SetAgentPathResult): void {
  if (r.status === 'ok') {
    log(`已在 ${r.file} 中设置 ${r.agent} 的 ${r.facet} 路径：${r.path}（证据：未验证，用户声明）`);
    return;
  }
  if (r.status === 'unsupported-facet') {
    err(`不支持：${r.reason}`);
    return;
  }
  err(`agents.toml 无法处理：${r.file}（${r.reason}）`);
}

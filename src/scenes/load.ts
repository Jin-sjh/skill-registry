// Agent 配置的写入（scene-model 任务 2.5）。读取与判别结构在 agent-config.ts（只读，供只读命令使用）。
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { defaultConfig, saveConfig } from '../config.js';
import { agentSettings, readAgentConfig, serializeAgentConfigV2 } from './agent-config.js';
import type { AgentConfigV2, AgentSettings } from './agent-config.js';
import { withWorkbenchLock } from './store.js';

export * from './agent-config.js';

export function writeAgentConfigV2(path: string, cfg: AgentConfigV2): void {
  mkdirSync(dirname(path), { recursive: true });
  const tempPath = `${path}.tmp.${process.pid}`;
  writeFileSync(tempPath, serializeAgentConfigV2(cfg));
  renameSync(tempPath, path);
}

// 只改该 Agent 的设置项，不触发迁移：schema 1（或不存在）按旧结构读写，schema 2 只改这几个键。
export function updateAgentSettings(path: string, patch: Partial<AgentSettings>): AgentSettings {
  return withWorkbenchLock(join(dirname(dirname(path)), 'skills', 'workbench.toml'), () => updateAgentSettingsLocked(path, patch));
}

function updateAgentSettingsLocked(path: string, patch: Partial<AgentSettings>): AgentSettings {
  const file = readAgentConfig(path);
  if (file.kind === 'v2') {
    const cfg = { ...file.config, ...stripUndefined(patch) };
    writeAgentConfigV2(path, cfg);
    return agentSettings({ kind: 'v2', config: cfg });
  }
  const cfg = file.kind === 'v1' ? file.config : defaultConfig();
  Object.assign(cfg, stripUndefined(patch));
  saveConfig(cfg, path);
  return agentSettings({ kind: 'v1', config: cfg });
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}


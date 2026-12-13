// 新模型的整体状态：共享场景文件 + 每个已迁移 Agent 的 schema 2 配置（scene-model C3）。只读。
import { allAdapters } from '../adapters/load.js';
import { buildContext } from '../sdk/context.js';
import { readAgentConfig } from './agent-config.js';
import type { AgentConfigV2 } from './agent-config.js';
import { effectiveScene } from './effective.js';
import type { EffectiveScene } from './effective.js';
import type { MigrationPlan } from './migrate.js';
import { emptyWorkbench, readWorkbench, workbenchPath } from './workbench.js';
import type { Workbench } from './workbench.js';

export interface AgentState {
  agent: string;
  path: string;
  config: AgentConfigV2;
}

export interface SceneModelState {
  workbench: Workbench;
  agents: Record<string, AgentState>; // 已迁移（schema 2）的 Agent
}

export interface ModelEnv {
  home: string;
  env: Record<string, string | undefined>;
  platform: NodeJS.Platform;
}

export function loadSceneModel(e: ModelEnv): SceneModelState {
  const agents: Record<string, AgentState> = {};
  const seen = new Set<string>();
  for (const a of allAdapters(e.home)) {
    const path = buildContext({ agent: a.name, home: e.home, env: e.env, platform: e.platform }).paths.configFile;
    if (seen.has(path)) continue;
    seen.add(path);
    let file;
    try {
      file = readAgentConfig(path);
    } catch {
      continue; // 无法解析的配置不在新模型里（迁移时会阻塞并报告）
    }
    if (file.kind === 'v2') agents[a.name] = { agent: a.name, path, config: file.config };
  }
  return { workbench: readWorkbench(workbenchPath(e.home)) ?? emptyWorkbench(), agents };
}

// 读命令在尚未迁移时使用：磁盘上已迁移的部分加上内存里的迁移结果。
export function modelWithPlan(disk: SceneModelState, plan: MigrationPlan): SceneModelState {
  const agents = { ...disk.agents };
  for (const a of plan.agents) agents[a.agent] = { agent: a.agent, path: a.path, config: a.config };
  return { workbench: plan.workbench, agents };
}

export function agentEffective(m: SceneModelState, agent: string, scene: string): EffectiveScene | undefined {
  return effectiveScene(m.workbench.scenes, m.agents[agent]?.config.overrides ?? {}, scene);
}

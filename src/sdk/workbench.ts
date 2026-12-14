// 多 Agent 入口（scene-model design D12，@experimental）：按“显式 Agent 或全部检测到的 Agent”逐个执行。
import type { AgentContext } from './context.js';
import { projection, withActions } from './client.js';
import type { ProjectionResult, SyncRunResult } from './client.js';
import type { FileResult } from '../projection/target.js';
import type { SyncResult } from '../service/sync.js';
import { editSceneModel, legacyWrites, sceneModelExists, syncSceneModel, useSceneModel } from '../service/subscriptions.js';
import type { SceneEditOptions, SceneEditResult, SceneSyncResult, SceneUseOptions, SceneUseResult } from '../service/subscriptions.js';
import { resolveTargets, runForAgents } from '../service/workbench.js';
import type { GroupResult, TargetOptions, Targets } from '../service/workbench.js';

export type { AgentGroup, GroupResult, Targets } from '../service/workbench.js';
export type { SceneEditOptions, SceneEditResult, SceneSyncResult, SceneUseAgent, SceneUseOptions, SceneUseResult } from '../service/subscriptions.js';

// 服务层的同步结果（logs）换成 SDK 的动作列表（actions），与 client.sync.run 的形状一致
type WithActions<T> = T extends { sync: SyncResult }
  ? Omit<T, 'sync' | 'projection'> & { sync: SyncRunResult } & (T extends { projection: FileResult[] } ? { projection: ProjectionResult[] } : unknown)
  : T;
type MapGroups<R> = R extends { agents: Array<infer G> } ? Omit<R, 'agents'> & { agents: Array<WithActions<G>> } : R;
export type WorkbenchUseResult = MapGroups<SceneUseResult>;
export type WorkbenchSyncResult = MapGroups<SceneSyncResult>;
export type WorkbenchEditResult = MapGroups<SceneEditResult>;

function withGroupActions<R extends { status: string }>(r: R): MapGroups<R> {
  if (!('agents' in r)) return r as MapGroups<R>;
  const agents = (r as unknown as { agents: Array<Record<string, unknown>> }).agents.map((g) =>
    'sync' in g
      ? {
          ...g,
          sync: withActions(g.sync as SyncResult),
          ...(g.projection ? { projection: (g.projection as FileResult[]).map((f) => projection(f)) } : {}),
        }
      : g,
  );
  return { ...r, agents } as MapGroups<R>;
}

export interface WorkbenchOptions {
  home: string;
  env: Record<string, string | undefined>;
  platform?: NodeJS.Platform;
  projectRoot?: string;
  agent?: string; // 显式 Agent（命令行的 --agent）
}

export interface Workbench {
  migrated(): boolean;
  /** 内部：旧写入模式（SKILLS_LEGACY_WRITES=1 且未迁移，测试构造迁移前配置用）。 */
  legacy(): boolean;
  /** scene 为 undefined 仅用于 --scope project --unpin。 */
  use(scene: string | undefined, opts?: SceneUseOptions): WorkbenchUseResult;
  sync(opts: { prune: boolean; dryRun: boolean; globalOnly?: boolean; projectOnly?: boolean }): WorkbenchSyncResult;
  add(skill: string, opts?: SceneEditOptions): WorkbenchEditResult;
  remove(skill: string, opts?: SceneEditOptions): WorkbenchEditResult;
  agents(): Targets;
  forEach<T extends { status: string }>(fn: (ctx: AgentContext) => T): GroupResult<T>;
}

/** @experimental scene-model 的多 Agent 入口：use、sync、add、remove 作用于全部检测到的 Agent（或给出的一个）。 */
export function createWorkbench(o: WorkbenchOptions): Workbench {
  const t: TargetOptions = { home: o.home, env: o.env, platform: o.platform ?? process.platform, projectRoot: o.projectRoot, explicit: o.agent };
  return {
    migrated: () => sceneModelExists(o.home),
    legacy: () => legacyWrites({ home: o.home, env: o.env }),
    use: (scene, uo = {}) => withGroupActions(useSceneModel(t, scene, uo)),
    sync: (so) => withGroupActions(syncSceneModel(t, so)),
    add: (skill, eo = {}) => withGroupActions(editSceneModel(t, 'add', skill, eo)),
    remove: (skill, eo = {}) => withGroupActions(editSceneModel(t, 'remove', skill, eo)),
    agents: () => resolveTargets(t),
    forEach: (fn) => runForAgents(t, fn),
  };
}

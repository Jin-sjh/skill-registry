// SDK 入口（design D2）。C6 加入 package.json 的 exports；在此之前只供仓库内引用与测试。
//
// 稳定：createClient、detectAgents、resolveDefaultAgent，以及 client 的 agent / sync / settings 分组。
// @experimental：client 的 scene / registry / harness / mcp / doctor 分组。

import { detectAdapters } from '../adapters/detect.js';
import type { AgentDetection } from '../adapters/detect.js';
import { allAdapters } from '../adapters/load.js';
import { homedir } from 'node:os';

export { createClient, clientFor } from './client.js';
export type {
  AgentInfo,
  Client,
  ClientHarnessStep,
  CreateClientOptions,
  HarnessUseResult,
  ProjectionResult,
  SceneList,
  SubscriptionResult,
  SurfaceStatus,
  SyncRunResult,
} from './client.js';
export { buildContext } from './context.js';
export type { AgentContext, AgentPaths, BuildContextOptions } from './context.js';
export { SdkError, isSdkError, toSdkError } from './errors.js';
export type { SdkErrorCode } from './errors.js';
export { actionCode } from './result.js';
export type { Action, ActionCode } from './result.js';
export { resolveDefaultAgent } from '../agents/resolve.js';
export type { AgentSource, StartupResolution } from '../agents/resolve.js';
export { findProjectRoot } from '../config.js';
// 桌面端后台检查用的状态签名（只读文件元数据）
export { stateSignature } from '../service/state-signature.js';
export type { Settings, StateOverview } from '../service/settings.js';
export type { BootstrapResult, ImportResult } from '../service/registry.js';
export type { Orphan } from '../service/orphans.js';
export type { MigrateOptions, MigrateResult, RollbackResult } from '../service/migrate.js';
export { createWorkbench } from './workbench.js';
export { HARNESS_DEPRECATED } from '../service/harness-scene.js';
export type { EditDefinitionResult, EditPatch, McpReference } from '../service/mcp.js';
export type { ProjectEditResult, ProjectEntry, ProjectListResult } from '../service/projects.js';
export type { AgentGroup, GroupResult, SceneSyncResult, SceneUseAgent, SceneUseOptions, SceneUseResult, Targets, Workbench, WorkbenchEditResult, WorkbenchOptions, WorkbenchSyncResult, WorkbenchUseResult } from './workbench.js';
export type { AgentListEntry, AgentListResult, FacetSupport, SetAgentPathResult } from '../service/agent-admin.js';
export type { ConfigGetResult, ConfigSetResult, ConfigValue } from '../service/settings.js';
export type { CaptureOptions, CapturePlan, CaptureResult, SceneExportOptions, SceneExportResult, SceneImportOptions, SceneImportResult, SceneListEntry, SceneListResult, SceneShowResult, SceneWriteResult } from '../service/scenes.js';
export type { CapturedMcp } from '../scenes/capture.js';
export type { BackupListEntry, RestoreResult } from '../service/backups.js';
export type { BackupEntry, BackupKind } from '../backups/scan.js';
export type { HealthFixEntry, HealthFixResult, HealthItem, HealthLevel, HealthReport } from '../service/health.js';
export type {
  InventoryAgentState,
  InventoryOptions,
  InventoryResult,
  InventoryRow,
  WhyReason,
  WhyResult,
  WhySubscription,
  WhyVersion,
} from '../service/inventory.js';
export type {
  InstallOptions,
  InstallProblem,
  InstallResult,
  InstallSkill,
  InstallState,
  NetOptions,
  UninstallOptions,
  UninstallResult,
  UninstallSubscriber,
  UninstallViewEntry,
  UpdateApplied,
  UpdateEntry,
  UpdateOptions,
  UpdateResult,
  UpdateState,
} from '../service/lifecycle.js';
export type { LinksStatusResult } from '../service/links.js';
export type { LinkState, LinkStatusEntry } from '../linking/status.js';
export type { AgentDetection } from '../adapters/detect.js';

/** 稳定：全部已知 Agent 的名称（用户在 agents.toml 定义的在前，其后是内置）。 */
export function knownAgents(opts: { home?: string } = {}): string[] {
  return allAdapters(opts.home ?? homedir()).map((a) => a.name);
}

/** 稳定：按内置顺序检测本机已有的 Agent（只检查目录是否存在，不执行程序）。 */
export function detectAgents(
  opts: { home?: string; env?: Record<string, string | undefined>; platform?: NodeJS.Platform } = {},
): AgentDetection[] {
  const home = opts.home ?? homedir();
  return detectAdapters(allAdapters(home), {
    home,
    env: opts.env ?? process.env,
    platform: opts.platform ?? process.platform,
  });
}

// harness 切换与恢复的共享服务（D3、D7）。服务层不输出文字：每个步骤通过 onStep 交给入口，
// 入口按自己的文字渲染。调用顺序与原 cmdHarnessUse / harnessUseApi 保持一致：
// 保存配置 → 同步技能视图 → MCP 投影 → 模型投影。harness.lock 的读取仍在 projectMcp / projectModel 内部，
// 因此损坏时的报错时机不变（D7）。
import { pruneBackups } from '../backups/retention.js';
import { join } from 'node:path';
import { harnessRestore, projectMcp, projectModel } from '../harness.js';
import type { ProjectResult } from '../harness.js';
import { readHarnessLock } from '../lock.js';
import type { AgentProfile } from '../adapters/schema.js';
import type { AgentContext } from '../sdk/context.js';
import { hasProjectConfig, readConfig, writeConfig } from './context.js';
import { syncScene } from './sync.js';
import type { SyncResult } from './sync.js';

export type HarnessStep =
  | { kind: 'scene'; harness: string; scene: string; dryRun: boolean; sceneMissing: boolean }
  | { kind: 'sync'; result: SyncResult; dryRun: boolean }
  | { kind: 'mcp-skipped'; agent: string }
  | { kind: 'mcp'; result: ProjectResult }
  | { kind: 'model'; result: ProjectResult };

export type UseHarnessResult = { status: 'missing' } | { status: 'ok' };

export type RestoreHarnessResult =
  | { status: 'lock-error'; message: string }
  | { status: 'not-found' }
  | {
      status: 'ok';
      // 每次 harnessRestore 调用返回的一组动作文字（保留分组，供 CLI 复现 I-001）
      restoredFiles: string[][];
      restored: boolean;
      projectionFiles: string[];
    };

// 计算 harness 投影目标路径：项目级（有 .skills.toml 的项目根）优先，否则用户级。
export function harnessTargets(profile: AgentProfile, root?: string): { mcpTarget?: string; modelTarget?: string } {
  const project = Boolean(root && hasProjectConfig(root));
  const mcpTarget = profile.mcpConfigPaths
    ? project
      ? join(root!, profile.mcpConfigPaths.project)
      : profile.mcpConfigPaths.user
    : undefined;
  const mc = profile.modelConfig;
  const modelTarget = mc && mc.kind === 'file'
    ? project && mc.path
      ? join(root!, mc.path)
      : mc.filePath
    : undefined;
  return { mcpTarget, modelTarget };
}

export function useHarness(
  ctx: AgentContext,
  name: string,
  opts: { dryRun: boolean; onStep?: (step: HarnessStep) => void },
): UseHarnessResult {
  const emit = opts.onStep ?? (() => {});
  const { dryRun } = opts;
  const cfg = readConfig(ctx);
  const harness = cfg.harnesses?.[name];
  if (!harness) return { status: 'missing' };

  // 1) 切换场景：场景不存在时仍记录 active_harness，但不切换场景（与原实现一致）
  const sceneMissing = !cfg.scenes[harness.scene];
  if (!dryRun) {
    if (!sceneMissing) cfg.active_scene = harness.scene;
    cfg.active_harness = name;
    writeConfig(ctx, cfg);
  }
  emit({ kind: 'scene', harness: name, scene: harness.scene, dryRun, sceneMissing });

  // 2) 技能视图同步
  emit({ kind: 'sync', result: syncScene(ctx, { prune: false, dryRun }), dryRun });

  // 3) MCP 投影
  const profile = ctx.profile;
  const { mcpTarget, modelTarget } = harnessTargets(profile, ctx.projectRoot);
  if (harness.mcp.length) {
    if (mcpTarget) {
      emit({
        kind: 'mcp',
        result: projectMcp({
          name,
          definitions: cfg.mcp ?? {},
          enabled: harness.mcp,
          profile,
          target: mcpTarget,
          lockPath: ctx.paths.harnessLockFile,
          dryRun,
        }),
      });
    } else {
      emit({ kind: 'mcp-skipped', agent: profile.name });
    }
  }

  // 4) 模型投影
  if (harness.model) {
    emit({
      kind: 'model',
      result: projectModel({
        name,
        model: harness.model,
        profile,
        target: modelTarget,
        lockPath: ctx.paths.harnessLockFile,
        dryRun,
      }),
    });
  }
  if (!dryRun) pruneBackups(ctx);
  return { status: 'ok' };
}

export function restoreHarness(ctx: AgentContext, name: string): RestoreHarnessResult {
  let lock: ReturnType<typeof readHarnessLock>;
  try {
    lock = readHarnessLock(ctx.paths.harnessLockFile);
  } catch (e) {
    return { status: 'lock-error', message: e instanceof Error ? e.message : String(e) };
  }
  if (!lock || lock.harness !== name) return { status: 'not-found' };

  const restoredFiles: string[][] = [];
  if (lock.mcpBackup && lock.mcpFile) restoredFiles.push(harnessRestore(lock.mcpBackup, lock.mcpFile));
  if (lock.modelBackup && lock.modelFile) restoredFiles.push(harnessRestore(lock.modelBackup, lock.modelFile));
  return {
    status: 'ok',
    restoredFiles,
    restored: restoredFiles.length > 0,
    projectionFiles: [lock.mcpFile, lock.modelFile].filter((f): f is string => Boolean(f)),
  };
}

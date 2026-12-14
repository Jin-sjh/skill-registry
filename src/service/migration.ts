// 迁移的触发入口（scene-model design D3 触发表，任务 3.4）。
//
// 命令在改用新模型时（C3–C6）在开头调用 migrationGate：
// - 读：在内存里计算迁移结果并使用，不写文件；“配置尚未迁移”提示交给调用方写到标准错误（--json 时进 warnings）。
// - 改场景模型：先在内存迁移结果上校验（validate 抛错则不迁移、不写任何文件），通过后持锁迁移。
// - 不碰场景模型：不迁移，按文件现有的 schema 读写。
// 任何类别开始前都先做崩溃恢复。SKILLS_NO_MIGRATE=1 时不迁移，改场景模型的命令返回 migration-required。
// C3–C5：没有共享场景文件时，改场景模型的命令在校验后返回 migration-required（用户确认，自动迁移在 C6 打开）。
//
// 本模块会写文件（迁移与恢复），不在只读命令的静态守卫范围内的 service/context.ts 里，单独成文件。
import type { SkillsConfig } from '../config.js';
import type { AgentContext } from '../sdk/context.js';
import { SdkError } from '../sdk/errors.js';
import { legacyViewFrom, loadLegacyView } from '../scenes/agent-config.js';
import { applyMigration, needsMigration, recoverMigration, StaleMigrationInput } from '../scenes/migrate-apply.js';
import { collectMigrationInput, prepareMigration } from '../scenes/migrate.js';
import type { MigrationInput, MigrationPlan, MigrationResult } from '../scenes/migrate.js';
import { loadSceneModel, modelWithPlan } from '../scenes/model.js';
import type { SceneModelState } from '../scenes/model.js';

export type MigrationKind = 'read' | 'write' | 'none';

export interface MigrationCommandOptions {
  apply?: boolean; // install/update/uninstall/import/restore/migrate/capture 的 --apply
  dryRun?: boolean;
  fix?: boolean; // doctor --fix
  key?: string; // config set 的键
  // 没有共享场景文件时，改场景模型的命令是否自动迁移。C3–C5 缺省为否（返回 migration-required），C6 起缺省为是（任务 7.8）。
  // 共享场景文件已存在时总是自动纳入新检测到的 Agent。
  autoMigrate?: boolean;
}

export const AUTO_MIGRATE_WITHOUT_WORKBENCH = true;

// 每个 Agent 自己的设置项：config set 这些键只改该 Agent 的配置，不碰场景模型。
const AGENT_SETTING_KEYS = new Set(['mode', 'link', 'share-registry', 'share_registry', 'tier-preset', 'tier_preset']);

const READ = new Set(['list', 'why', 'scene list', 'scene show', 'scene export', 'harness list', 'store orphans', 'doctor', 'agent list', 'config get']);
const PREVIEW_UNLESS_APPLY = new Set(['install', 'update', 'uninstall', 'import', 'restore', 'migrate', 'capture', 'scene capture', 'scene import']);
const WRITE = new Set([
  'use', 'sync', 'add', 'remove', 'mcp add', 'mcp edit', 'mcp remove', 'init', 'config set',
  'harness use', 'harness add', 'harness remove', 'harness set-model', 'harness add-mcp', 'harness remove-mcp',
]);
const NONE_WITH_APPLY = new Set(['restore', 'install', 'update', 'uninstall']);

export function migrationKind(command: string, opts: MigrationCommandOptions = {}): MigrationKind {
  if (command === 'harness restore') return 'none';
  if (command === 'doctor' && opts.fix) return 'none';
  if (command === 'config set' && opts.key && AGENT_SETTING_KEYS.has(opts.key)) return 'none';
  if (opts.dryRun) return 'read';
  if (READ.has(command)) return 'read';
  if (PREVIEW_UNLESS_APPLY.has(command)) {
    if (!opts.apply) return 'read';
    return NONE_WITH_APPLY.has(command) ? 'none' : 'write';
  }
  if (WRITE.has(command) || command.startsWith('scene ')) return 'write';
  return 'none';
}

export const MIGRATION_NOTICE = '配置尚未迁移到场景模型：运行 skills migrate 预览，skills migrate --apply 执行。';

export interface GateResult {
  config?: SkillsConfig; // 读：本 Agent 在（内存）迁移结果上的旧形状配置
  model?: SceneModelState; // 读：新模型状态（尚未迁移时为内存结果）；写：迁移后的磁盘状态
  notice?: string; // 读：给调用方的提示
  migration?: MigrationPlan; // 写：本次执行的迁移
  status?: 'migration-required'; // 写：SKILLS_NO_MIGRATE=1 且需要迁移
}

function viewFor(ctx: AgentContext, plan: MigrationResult | undefined): SkillsConfig {
  if (plan && !('blocked' in plan)) {
    const am = plan.agents.find((a) => a.agent === ctx.adapter.name);
    if (am) return legacyViewFrom(plan.workbench, am.config);
  }
  return loadLegacyView(ctx.home, ctx.paths.configFile);
}

function blockedText(plan: MigrationResult): string {
  return 'blocked' in plan ? plan.reasons.map((r) => `${r.file}：${r.reason}`).join('\n') : '';
}

export function migrationGate(
  ctx: AgentContext,
  command: string,
  opts: MigrationCommandOptions = {},
  validate?: (view: SkillsConfig, model: SceneModelState) => void,
): GateResult {
  const env = { home: ctx.home, env: ctx.env, platform: ctx.platform };
  recoverMigration(ctx.home);
  const kind = migrationKind(command, opts);
  if (kind === 'none') return {};
  const input: MigrationInput = collectMigrationInput({ home: ctx.home, env: ctx.env, platform: ctx.platform, projectRoot: ctx.projectRoot });

  if (kind === 'read') {
    const skipped = new Set(input.existing?.skippedAgents ?? []);
    const pendingAgents = input.agents.filter((a) => !skipped.has(a.agent));
    const disk = loadSceneModel(env);
    if (!pendingAgents.length && !input.blockers.length) return { config: viewFor(ctx, undefined), model: disk };
    const plan = prepareMigration(input);
    if ('blocked' in plan) {
      return { config: viewFor(ctx, undefined), model: disk, notice: `${MIGRATION_NOTICE}\n迁移目前无法进行：\n${blockedText(plan)}` };
    }
    return { config: viewFor(ctx, plan), model: modelWithPlan(disk, plan), notice: pendingAgents.length ? MIGRATION_NOTICE : undefined };
  }

  // 改场景模型
  if (!needsMigration(input) && !input.blockers.length) {
    const disk = loadSceneModel(env);
    validate?.(viewFor(ctx, undefined), disk);
    return { model: disk };
  }
  if (ctx.env.SKILLS_NO_MIGRATE === '1' || (ctx.env.SKILLS_LEGACY_WRITES === '1' && !input.existing)) return { status: 'migration-required' };
  const plan = prepareMigration(input);
  if ('blocked' in plan) throw new SdkError('MIGRATION_BLOCKED', `迁移无法进行，未写任何文件：\n${blockedText(plan)}`);
  validate?.(viewFor(ctx, plan), modelWithPlan(loadSceneModel(env), plan));
  if (!input.existing && !(opts.autoMigrate ?? AUTO_MIGRATE_WITHOUT_WORKBENCH)) return { status: 'migration-required' };
  const collect = (): MigrationInput => collectMigrationInput({ home: ctx.home, env: ctx.env, platform: ctx.platform, projectRoot: ctx.projectRoot });
  let cur = { input, plan };
  for (let attempt = 0; ; attempt++) {
    try {
      applyMigration({ home: ctx.home, input: cur.input, plan: cur.plan, recollect: collect });
      break;
    } catch (e) {
      if (!(e instanceof StaleMigrationInput) || attempt >= 2) throw e;
      // 别的进程在计算之后改了配置：重新采集；已经迁移完成就不再写
      const fresh = collect();
      if (!needsMigration(fresh) && !fresh.blockers.length) return { model: loadSceneModel(env) };
      const again = prepareMigration(fresh);
      if ('blocked' in again) throw new SdkError('MIGRATION_BLOCKED', `迁移无法进行，未写任何文件：\n${blockedText(again)}`);
      validate?.(viewFor(ctx, again), modelWithPlan(loadSceneModel(env), again));
      cur = { input: fresh, plan: again };
    }
  }
  return { migration: cur.plan, model: loadSceneModel(env) };
}

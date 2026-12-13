// 迁移的触发入口（scene-model design D3 触发表，任务 3.4）。
//
// 命令在改用新模型时（C3–C6）在开头调用 migrationGate：
// - 读：在内存里计算迁移结果并使用，不写文件；“配置尚未迁移”提示交给调用方写到标准错误（--json 时进 warnings）。
// - 改场景模型：先在内存迁移结果上校验（validate 抛错则不迁移、不写任何文件），通过后持锁迁移。
// - 不碰场景模型：不迁移，按文件现有的 schema 读写。
// 任何类别开始前都先做崩溃恢复。SKILLS_NO_MIGRATE=1 时不迁移，改场景模型的命令返回 migration-required。
//
// 本模块会写文件（迁移与恢复），不在只读命令的静态守卫范围内的 service/context.ts 里，单独成文件。
import type { SkillsConfig } from '../config.js';
import type { AgentContext } from '../sdk/context.js';
import { SdkError } from '../sdk/errors.js';
import { legacyViewFrom, loadLegacyView } from '../scenes/agent-config.js';
import { applyMigration, needsMigration, recoverMigration } from '../scenes/migrate-apply.js';
import { collectMigrationInput, prepareMigration } from '../scenes/migrate.js';
import type { MigrationInput, MigrationPlan, MigrationResult } from '../scenes/migrate.js';

export type MigrationKind = 'read' | 'write' | 'none';

export interface MigrationCommandOptions {
  apply?: boolean; // install/update/uninstall/import/restore/migrate/capture 的 --apply
  dryRun?: boolean;
  fix?: boolean; // doctor --fix
  key?: string; // config set 的键
}

// 每个 Agent 自己的设置项：config set 这些键只改该 Agent 的配置，不碰场景模型。
const AGENT_SETTING_KEYS = new Set(['mode', 'link', 'share-registry', 'share_registry', 'tier-preset', 'tier_preset']);

const READ = new Set(['list', 'why', 'scene list', 'scene show', 'store orphans', 'doctor', 'agent list', 'config get']);
const PREVIEW_UNLESS_APPLY = new Set(['install', 'update', 'uninstall', 'import', 'restore', 'migrate', 'capture', 'scene import']);
const WRITE = new Set(['use', 'sync', 'add', 'remove', 'mcp add', 'mcp edit', 'mcp remove', 'init', 'config set']);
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

export const MIGRATION_NOTICE = '配置尚未迁移到场景模型：运行 skills migrate 预览，skills migrate --apply 执行（执行会改变场景的命令时也会自动迁移）。';

export interface GateResult {
  config?: SkillsConfig; // 读：本 Agent 在（内存）迁移结果上的旧形状配置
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
  validate?: (view: SkillsConfig) => void,
): GateResult {
  recoverMigration(ctx.home);
  const kind = migrationKind(command, opts);
  if (kind === 'none') return {};
  const input: MigrationInput = collectMigrationInput({ home: ctx.home, env: ctx.env, platform: ctx.platform, projectRoot: ctx.projectRoot });

  if (kind === 'read') {
    const skipped = new Set(input.existing?.skippedAgents ?? []);
    const pendingAgents = input.agents.filter((a) => !skipped.has(a.agent));
    if (!pendingAgents.length && !input.blockers.length) return { config: viewFor(ctx, undefined) };
    const plan = prepareMigration(input);
    if ('blocked' in plan) {
      return { config: viewFor(ctx, undefined), notice: `${MIGRATION_NOTICE}\n迁移目前无法进行：\n${blockedText(plan)}` };
    }
    return { config: viewFor(ctx, plan), notice: pendingAgents.length ? MIGRATION_NOTICE : undefined };
  }

  // 改场景模型
  if (!needsMigration(input) && !input.blockers.length) {
    validate?.(viewFor(ctx, undefined));
    return {};
  }
  if (ctx.env.SKILLS_NO_MIGRATE === '1') return { status: 'migration-required' };
  const plan = prepareMigration(input);
  if ('blocked' in plan) throw new SdkError('MIGRATION_BLOCKED', `迁移无法进行，未写任何文件：\n${blockedText(plan)}`);
  validate?.(viewFor(ctx, plan));
  applyMigration({ home: ctx.home, input, plan });
  return { migration: plan };
}

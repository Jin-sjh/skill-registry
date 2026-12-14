// 健康检查（registry-foundation design D12、D13，规格 health-check）。
// checkHealth 只读；某个文件无法解析时该项报错，其余检查继续。fixHealth（doctor --fix）见文件末尾。
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, sep } from 'node:path';
import { loadProjectConfig, projectConfigPath } from '../config.js';
import type { LinkKind } from '../adapters/schema.js';
import type { SkillsConfig } from '../config.js';
import { doctor } from '../doctor.js';
import type { DoctorFinding } from '../doctor.js';
import { currentMcpDigest, currentModelDigest } from '../harness.js';
import { pruneBackups } from '../backups/retention.js';
import { backupView } from '../linking/backup.js';
import { realFs } from '../linking/fs-ops.js';
import type { FsOps } from '../linking/fs-ops.js';
import { autoOrderFor, placeEntry } from '../linking/strategy.js';
import { readProjectionLock } from '../lock.js';
import { migrationLogPath, needsMigration, pendingPath } from '../scenes/migrate-apply.js';
import { collectMigrationInput } from '../scenes/migrate.js';
import { readWorkbench, workbenchPath } from '../scenes/workbench.js';
import { readSources } from '../registry/sources.js';
import type { AgentContext } from '../sdk/context.js';
import { parseFrontmatter } from '../yaml.js';
import { hasProjectConfig, projectViewOf, readConfig, registryDirOf } from './context.js';
import { linksStatus } from './links.js';
import { MIGRATION_NOTICE } from './migration.js';
import { legacyWrites } from './subscriptions.js';
import type { LinksStatusResult } from './links.js';

export type HealthLevel = 'ok' | 'warn' | 'error';

export interface HealthItem {
  id: string; // 检查项的稳定标识，如 config.global、view.dangling
  level: HealthLevel;
  message: string;
  path?: string;
  scope?: 'global' | 'project'; // 视图检查
  name?: string; // 技能名或视图条目名
  fix?: 'relink' | 'recopy'; // doctor --fix 会处理：重建链接 / 用注册表内容重新复制
}

export interface HealthReport {
  items: HealthItem[];
  findings: DoctorFinding[]; // 依赖扫描，与 doctor.run() 相同
  summary: { ok: number; warn: number; error: number };
}

const reasonOf = (e: unknown): string => (e instanceof Error ? e.message.split('\n')[0] : String(e));

function within(p: string, root: string): boolean {
  return p === root || p.startsWith(root.endsWith(sep) ? root : root + sep);
}

function realOr(p: string): string | undefined {
  try {
    return realpathSync(p);
  } catch {
    return undefined;
  }
}

// 订阅解析出的技能：悬空链接、过期副本取自链接状态查询；尚未同步的合并成一条。
function resolvedItems(scope: 'global' | 'project', status: LinksStatusResult, label: string): HealthItem[] {
  const items: HealthItem[] = [];
  if (status.errors.length) {
    return [{ id: 'view.resolve', level: 'error', scope, message: `${label}视图：订阅解析失败，无法逐条核对（${status.errors.join('；')}）` }];
  }
  for (const e of status.entries) {
    const sourceExists = existsSync(e.source);
    if (e.state === 'dangling') {
      items.push({
        id: 'view.dangling',
        level: 'error',
        scope,
        name: e.name,
        path: e.path,
        message: `${label}视图 ${e.name}@${e.version}：悬空链接（目标不存在）`,
        ...(sourceExists ? { fix: 'relink' as const } : {}),
      });
    } else if (e.state === 'copy-stale') {
      items.push({
        id: 'view.copy-stale',
        level: 'warn',
        scope,
        name: e.name,
        path: e.path,
        message: `${label}视图 ${e.name}@${e.version}：副本已过期（内容与注册表不一致；--fix 会先备份视图，再用注册表内容覆盖它）`,
        ...(sourceExists ? { fix: 'recopy' as const } : {}),
      });
    }
  }
  const missing = status.entries.filter((e) => e.state === 'missing').map((e) => e.name);
  if (missing.length) {
    items.push({ id: 'view.missing', level: 'warn', scope, message: `${label}视图：${missing.length} 个已订阅的技能尚未同步（${missing.join(', ')}）。执行 skills sync` });
  }
  if (!items.length) {
    items.push({ id: `view.${scope}`, level: 'ok', scope, path: status.viewDir, message: `${label}视图：${status.entries.length} 个已订阅的技能状态正常` });
  }
  return items;
}

// 视图目录里的全部条目：链接目标不存在、链接指向注册表之外、含标记文件却不在解析结果里。
function scanItems(scope: 'global' | 'project', viewDir: string, registry: string, marker: string, resolved: Set<string>, label: string): HealthItem[] {
  if (!existsSync(viewDir)) return [];
  const registryReal = realOr(registry) ?? registry;
  const items: HealthItem[] = [];
  for (const name of readdirSync(viewDir).sort()) {
    if (name.startsWith('.') || name.includes('.bak')) continue;
    const path = join(viewDir, name);
    let st;
    try {
      st = lstatSync(path);
    } catch {
      continue;
    }
    if (st.isSymbolicLink()) {
      const target = realOr(path);
      if (!target) {
        // 解析结果里的悬空链接已由链接状态查询报告
        if (!resolved.has(name)) items.push({ id: 'view.scan.dangling', level: 'error', scope, name, path, message: `${label}视图 ${name}：链接目标不存在（不在订阅解析结果里，只报告）` });
      } else if (!within(target, registryReal)) {
        items.push({ id: 'view.scan.outside', level: 'warn', scope, name, path, message: `${label}视图 ${name}：链接指向注册表之外（${target}）` });
      }
      continue;
    }
    if (!st.isDirectory() || resolved.has(name)) continue;
    if (existsSync(join(path, marker))) {
      items.push({ id: 'view.scan.unmanaged', level: 'warn', scope, name, path, message: `${label}视图 ${name}：含 ${marker}，但不在订阅解析结果里` });
    }
  }
  return items;
}

// 注册表里版本目录名与 frontmatter 版本不一致的条目。
function versionMismatches(registry: string): HealthItem[] {
  if (!existsSync(registry)) return [];
  const items: HealthItem[] = [];
  for (const name of readdirSync(registry).sort()) {
    if (name.startsWith('.')) continue;
    const nameDir = join(registry, name);
    if (!statSync(nameDir).isDirectory()) continue;
    for (const ver of readdirSync(nameDir).sort()) {
      if (ver.startsWith('.')) continue;
      const md = join(nameDir, ver, 'SKILL.md');
      if (!existsSync(md)) continue;
      const declared = parseFrontmatter(readFileSync(md, 'utf8')).version;
      if (declared !== undefined && String(declared) !== ver) {
        items.push({
          id: 'registry.version-mismatch',
          level: 'warn',
          name,
          path: join(nameDir, ver),
          message: `注册表 ${name}：目录名 ${ver} 与 frontmatter 的版本 ${String(declared)} 不一致`,
        });
      }
    }
  }
  return items;
}

// 检出投影：重新计算目标文件里受管内容的摘要，与投影记录比较（registry-foundation D13）。
// scene-model（任务 5.6）：按目标文件逐条检查（含 Codex 的 TOML）。先列全部 MCP 目标，再列全部模型目标；
// 只有一份 MCP、一份模型记录时，输出与改动前相同。已迁移时提示用 skills use 恢复。
function harnessItems(ctx: AgentContext): HealthItem[] {
  const path = ctx.paths.harnessLockFile;
  let lock;
  try {
    lock = readProjectionLock(path);
  } catch (e) {
    return [{ id: 'harness.lock', level: 'error', path, message: `harness.lock 无法解析（${reasonOf(e)}）` }];
  }
  if (!lock) return [{ id: 'harness.lock', level: 'ok', path, message: 'harness.lock：没有检出记录' }];
  const items: HealthItem[] = [{ id: 'harness.lock', level: 'ok', path, message: `harness.lock 可解析（当前检出 ${lock.harness}）` }];
  const again = existsSync(workbenchPath(ctx.home)) ? 'skills use' : 'harness use';
  const unknown = `无法判断，重新执行 ${again} 后可检查`;
  const mc = ctx.profile.modelConfig;
  const mcpTargets = lock.targets.filter((t) => t.mcp && t.managed.length);
  const modelTargets = lock.targets.filter((t) => t.modelSide && t.model);
  for (const t of mcpTargets) {
    const base = { id: 'harness.mcp', path: t.file };
    if (!t.mcpDigest) items.push({ ...base, level: 'warn', message: `MCP 投影是否被外部改动：${unknown}` });
    else if (currentMcpDigest(t.file, t.managed) !== t.mcpDigest) {
      items.push({ ...base, level: 'warn', message: `MCP 投影被外部改动：${t.file}（受管条目 ${t.managed.join(', ')}）。重新执行 ${again} 可恢复` });
    } else items.push({ ...base, level: 'ok', message: 'MCP 投影与检出时一致' });
  }
  for (const t of modelTargets) {
    const base = { id: 'harness.model', path: t.file };
    const now = mc ? currentModelDigest(t.file, mc, t.model!) : undefined;
    if (!t.modelDigest) items.push({ ...base, level: 'warn', message: `模型投影是否被外部改动：${unknown}` });
    else if (now !== t.modelDigest) {
      items.push({ ...base, level: 'warn', message: `模型投影被外部改动：${t.file}。重新执行 ${again} 可恢复` });
    } else items.push({ ...base, level: 'ok', message: '模型投影与检出时一致' });
  }
  return items;
}

// 迁移状态（scene-model 任务 5.6）：共享场景文件能否解析、未完成迁移的残留、被 --skip-agent 排除的 Agent。只读，不触发迁移。
// “存在未迁移的旧配置”的警告在自动迁移打开时（任务 7.8）加入：此前未迁移是正常状态，且旧基线的 doctor 输出须保持不变。
function migrationItems(ctx: AgentContext): HealthItem[] {
  const wbPath = workbenchPath(ctx.home);
  const items: HealthItem[] = [];
  const dir = dirname(wbPath);
  const residue = [migrationLogPath(ctx.home), pendingPath(ctx.home)].filter((p) => existsSync(p));
  if (residue.length) {
    items.push({
      id: 'migration.residue',
      level: 'error',
      path: dir,
      message: `上次迁移没有完成，留下了 ${residue.map((p) => basename(p)).join('、')}；运行下一条 skills 命令时会自动复原`,
    });
  }
  if (!existsSync(wbPath)) {
    // scene-model（任务 7.8）：自动迁移打开后，未迁移的旧配置是待处理状态（不做崩溃恢复、不写任何文件）
    try {
      if (!legacyWrites(ctx) && needsMigration(collectMigrationInput({ home: ctx.home, env: ctx.env, platform: ctx.platform, projectRoot: ctx.projectRoot }))) {
        items.push({ id: 'migration.pending', level: 'warn', path: wbPath, message: MIGRATION_NOTICE });
      }
    } catch {
      // 无法收集（例如配置无法解析）时由其他检查项报告
    }
    return items;
  }
  try {
    const wb = readWorkbench(wbPath);
    items.push({ id: 'workbench', level: 'ok', path: wbPath, message: '共享场景文件可解析' });
    if (wb?.skippedAgents.length) {
      items.push({
        id: 'migration.skipped',
        level: 'warn',
        path: wbPath,
        message: `这些 Agent 在迁移时被排除，不在场景模型里：${wb.skippedAgents.join(', ')}（要纳入，运行 skills migrate --apply）`,
      });
    }
    // 已有共享场景文件，但某个 Agent 的配置存在且不是 schema 2：多半被旧版本（如旧版桌面端）改写，丢了 schema 键
    try {
      const skipped = new Set(wb?.skippedAgents ?? []);
      const legacy = collectMigrationInput({ home: ctx.home, env: ctx.env, platform: ctx.platform, projectRoot: ctx.projectRoot })
        .agents.filter((a) => a.config && !skipped.has(a.agent) && (wb?.migratedFrom ?? []).includes(a.agent))
        .map((a) => a.agent);
      if (legacy.length) {
        items.push({
          id: 'migration.legacy-config',
          level: 'warn',
          path: wbPath,
          message: `这些 Agent 的配置不是 schema 2，可能被旧版本改写：${legacy.join(', ')}；下一条改动场景的命令会重新迁移它们。桌面端与命令行需同时升级`,
        });
      }
    } catch {
      // 无法收集时由其他检查项报告
    }
  } catch (e) {
    items.push({ id: 'workbench', level: 'error', path: wbPath, message: `共享场景文件无法解析（${reasonOf(e)}）` });
  }
  return items;
}

export function checkHealth(ctx: AgentContext): HealthReport {
  const items: HealthItem[] = [];
  let findings: DoctorFinding[] = [];
  const root = ctx.projectRoot;

  // 1) 配置
  let cfg: SkillsConfig | undefined;
  try {
    cfg = readConfig(ctx);
    items.push({ id: 'config.global', level: 'ok', path: ctx.paths.configFile, message: '全局配置可解析' });
  } catch (e) {
    items.push({ id: 'config.global', level: 'error', path: ctx.paths.configFile, message: `全局配置无法解析（${reasonOf(e)}）` });
  }
  let projectOk = true;
  if (hasProjectConfig(root)) {
    try {
      loadProjectConfig(root);
      items.push({ id: 'config.project', level: 'ok', path: projectConfigPath(root), message: '项目配置可解析' });
    } catch (e) {
      projectOk = false;
      items.push({ id: 'config.project', level: 'error', path: projectConfigPath(root), message: `项目配置无法解析（${reasonOf(e)}）` });
    }
  }

  // 2) 不依赖配置的检查
  items.push(...migrationItems(ctx));
  items.push(...harnessItems(ctx));
  const agentDir = dirname(ctx.paths.viewDir);
  items.push(
    existsSync(agentDir)
      ? { id: 'agent.dir', level: 'ok', path: agentDir, message: `Agent 目录存在（${ctx.adapter.name}）` }
      : { id: 'agent.dir', level: 'warn', path: agentDir, message: `Agent 目录缺失（${ctx.adapter.name}）：${agentDir} 不存在，可能没有安装该 Agent` },
  );

  // 3) 注册表与视图：需要全局配置（注册表位置与订阅都在其中）
  if (!cfg) {
    items.push({ id: 'skipped', level: 'warn', message: '全局配置无法解析，跳过了注册表、视图与依赖扫描的检查' });
  } else {
    const registry = registryDirOf(ctx, cfg);
    try {
      const n = readSources(registry).length;
      items.push({ id: 'registry.sources', level: 'ok', path: registry, message: `来源索引可解析（${n} 条记录）` });
    } catch (e) {
      items.push({ id: 'registry.sources', level: 'error', path: registry, message: `来源索引无法解析（${reasonOf(e)}）` });
    }
    const mismatches = versionMismatches(registry);
    items.push(...(mismatches.length ? mismatches : [{ id: 'registry.versions', level: 'ok' as const, path: registry, message: '注册表的版本目录名与 frontmatter 一致' }]));

    const scopes: Array<['global' | 'project', string, string]> = [['global', ctx.paths.viewDir, '全局']];
    if (root && hasProjectConfig(root)) scopes.push(['project', projectViewOf(ctx, root), '项目']);
    if (!projectOk) {
      items.push({ id: 'view.resolve', level: 'error', message: '项目配置无法解析，视图检查无法核对订阅；只扫描视图条目' });
    }
    for (const [scope, viewDir, label] of scopes) {
      let resolved = new Set<string>();
      if (projectOk) {
        const status = linksStatus(ctx, scope);
        resolved = new Set(status.entries.map((e) => e.name));
        items.push(...resolvedItems(scope, status, label));
      }
      items.push(...scanItems(scope, viewDir, registry, ctx.paths.skillMarker, resolved, label));
    }

    // 4) 依赖扫描（与 doctor.run() 相同）
    findings = doctor(registry);
    if (!findings.length) items.push({ id: 'deps', level: 'ok', message: '未检测到未声明的跨技能引用。' });
    for (const f of findings) {
      items.push({ id: 'deps', level: 'warn', name: f.skill, message: `${f.skill}@${f.version} 可能缺少 depends_on 声明，建议声明: ${f.suggested.join(', ')}` });
    }
  }

  const count = (level: HealthLevel): number => items.filter((i) => i.level === level).length;
  return { items, findings, summary: { ok: count('ok'), warn: count('warn'), error: count('error') } };
}

// ---- doctor --fix ----
// 只处理“在订阅解析结果里、注册表版本目录存在”的条目：悬空链接按当前链接策略重建，过期副本用注册表内容重新复制。
// 动手之前先备份该视图。不删除任何条目，不改配置、注册表、来源索引与两个锁文件。

export interface HealthFixEntry {
  scope: 'global' | 'project';
  name: string;
  version: string;
  path: string; // 视图中的条目
  was: 'dangling' | 'copy-stale';
  ok: boolean;
  action: string; // placeEntry 的动作句子
  overwritten: boolean; // 过期副本被注册表内容覆盖（可能是用户直接改过的内容）
  backupEntry?: string; // overwritten 时：原内容在备份里的位置
}

export interface HealthFixResult {
  backups: Array<{ scope: 'global' | 'project'; viewDir: string; backup: string }>;
  fixed: HealthFixEntry[];
  after: HealthReport; // 修复后的复查
}

export function fixHealth(ctx: AgentContext, deps: { fs?: FsOps } = {}): HealthFixResult {
  const ops = deps.fs ?? realFs;
  const result: HealthFixResult = { backups: [], fixed: [], after: { items: [], findings: [], summary: { ok: 0, warn: 0, error: 0 } } };
  let cfg: SkillsConfig | undefined;
  try {
    cfg = readConfig(ctx);
  } catch {
    cfg = undefined; // 配置无法解析：没有可靠的解析结果，什么都不修
  }
  if (cfg) {
    const order: LinkKind[] = cfg.link === 'copy' ? ['copy'] : cfg.link === 'auto' ? autoOrderFor(ctx.adapter, ctx.platform) : ['symlink', 'copy'];
    const scopes: Array<'global' | 'project'> = ctx.projectRoot && hasProjectConfig(ctx.projectRoot) ? ['global', 'project'] : ['global'];
    for (const scope of scopes) {
      let status: LinksStatusResult;
      try {
        status = linksStatus(ctx, scope);
      } catch {
        continue;
      }
      const targets = status.entries.filter((e) => (e.state === 'dangling' || e.state === 'copy-stale') && existsSync(e.source));
      if (!targets.length || !status.viewDir) continue;
      const backup = backupView(status.viewDir);
      result.backups.push({ scope, viewDir: status.viewDir, backup });
      for (const e of targets) {
        const stale = e.state === 'copy-stale';
        const action = placeEntry(e.source, e.path, stale ? ['copy'] : order, ctx.profile.linkStyle, ops);
        result.fixed.push({
          scope,
          name: e.name,
          version: e.version,
          path: e.path,
          was: stale ? 'copy-stale' : 'dangling',
          ok: !/^(复制|链接)失败/.test(action),
          action,
          overwritten: stale,
          ...(stale ? { backupEntry: join(backup, e.name) } : {}),
        });
      }
    }
  }
  if (result.backups.length) pruneBackups(ctx, { protect: result.backups.map((b) => b.backup) });
  result.after = checkHealth(ctx);
  return result;
}

// UI 后端 API 层：复用底层纯函数，向渲染进程暴露 JSON 接口。
// 不直接 import index.ts（其 main() 会在加载时执行），所有命令逻辑在此基于
// config / registry / resolver / materialize / lock / harness / profiles 重新组合。

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { AGENT_NAME, AGENT_PROFILE } from '../agent.js';
import {
  CONFIG_PATH,
  LOCK_PATH,
  VIEW_DIR,
  activeGlobalEnabled,
  activeProjectEnabled,
  findProjectRoot,
  loadConfig,
  loadProjectConfig,
  projectConfigPath,
  projectLockPath,
  projectViewDir,
  resolveRegistryDir,
  saveConfig,
  saveProjectConfig,
} from '../config.js';
import {
  ensureRegistry,
  listSkills,
  migrateLegacyRegistries,
  planMigrate,
  runMigrate,
} from '../registry.js';
import { allProfiles } from '../profiles.js';
import { resolveContext } from '../resolver.js';
import { backupView, materialize, restoreView } from '../materialize.js';
import { writeLock, readHarnessLock } from '../lock.js';
import { hashSkillDir } from '../crypto.js';
import { doctor } from '../doctor.js';
import { harnessRestore, projectMcp, projectModel } from '../harness.js';
import type { SkillsConfig } from '../config.js';
import type { AgentProfile } from '../profiles.js';
import type { MCPDefinition, ResolvedSkill } from '../types.js';
import type { ProjectResult } from '../harness.js';

export interface ApiResult {
  ok: boolean;
  data?: unknown;
  error?: string;
}

// ---- 胶水工具（复刻 index.ts 的 cmd 逻辑，但不碰 console） ----

function resolveRoot(p?: string): string | undefined {
  if (p && existsSync(p)) return p;
  return findProjectRoot();
}

function hasProjectConfig(root?: string): root is string {
  return Boolean(root && existsSync(projectConfigPath(root)));
}

function lockEntries(skills: ResolvedSkill[], scene: string) {
  return skills.map((s) => ({
    name: s.name,
    version: s.version,
    hash: hashSkillDir(s.dir),
    scene,
    scope: s.scope,
    sourceConfig: s.sourceConfig,
  }));
}

function computeContext(cfg: SkillsConfig, root?: string) {
  const projectCfg = root && hasProjectConfig(root) ? loadProjectConfig(root) : undefined;
  return resolveContext(
    activeGlobalEnabled(cfg),
    root && projectCfg ? activeProjectEnabled(projectCfg, cfg.active_scene) : [],
    cfg.mode,
    undefined,
    { global: CONFIG_PATH, project: root ? projectConfigPath(root) : undefined },
  );
}

function harnessTargets(profile: AgentProfile, root?: string) {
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

function syncViewApi(
  skills: ResolvedSkill[],
  viewDir: string,
  link: 'symlink' | 'copy',
  prune: boolean,
  dryRun: boolean,
  label: string,
): string[] {
  const logs: string[] = [];
  if (!dryRun) {
    const backup = backupView(viewDir);
    if (backup) logs.push(`已备份${label}视图 -> ${backup}`);
  }
  materialize(skills, link, prune, dryRun, viewDir, AGENT_PROFILE.skillMarker, AGENT_PROFILE.linkStyle).forEach(
    (a) => logs.push(a),
  );
  return logs;
}

interface SyncOutput {
  logs: string[];
  warnings: string[];
  errors: string[];
  summary: string;
}

function runSyncApi(
  opts: { prune: boolean; dryRun: boolean; globalOnly?: boolean; projectOnly?: boolean; restore?: string },
  root?: string,
): SyncOutput {
  const out: SyncOutput = { logs: [], warnings: [], errors: [], summary: '' };
  if (opts.restore) {
    const target = opts.projectOnly && root ? projectViewDir(root) : VIEW_DIR;
    restoreView(opts.restore, target).forEach((l) => out.logs.push(l));
    out.summary = `已从 ${opts.restore} 恢复视图`;
    return out;
  }
  const cfg = loadConfig();
  const shouldGlobal = !opts.projectOnly;
  const shouldProject = !opts.globalOnly && hasProjectConfig(root);
  if (opts.projectOnly && !hasProjectConfig(root)) {
    out.errors.push('当前目录未找到 .skills.toml，无法同步项目视图。');
    return out;
  }
  const ctx = computeContext(cfg, root);
  ctx.warnings.forEach((w) => out.warnings.push(w));
  if (ctx.errors.length) {
    ctx.errors.forEach((e) => out.errors.push(e));
    out.errors.push('存在错误，未物化任何视图。');
    return out;
  }
  if (shouldGlobal) {
    out.logs.push(...syncViewApi(ctx.globalSkills, VIEW_DIR, cfg.link, opts.prune, opts.dryRun, '全局'));
    if (!opts.dryRun) {
      writeLock(lockEntries(ctx.globalSkills, cfg.active_scene), cfg.active_scene, cfg.mode, LOCK_PATH, 'global');
    }
  }
  if (shouldProject && root) {
    const view = projectViewDir(root);
    out.logs.push(...syncViewApi(ctx.projectSkills, view, cfg.link, opts.prune, opts.dryRun, '项目'));
    if (!opts.dryRun) {
      writeLock(
        lockEntries(ctx.projectSkills, cfg.active_scene),
        cfg.active_scene,
        cfg.mode,
        projectLockPath(root),
        'project',
        root,
      );
    }
  }
  out.summary =
    `已同步场景 ${cfg.active_scene}` +
    (shouldGlobal ? `：全局 ${ctx.globalSkills.length} 个` : '') +
    (shouldProject ? `，项目 ${ctx.projectSkills.length} 个` : '') +
    (opts.dryRun ? '（dry-run）' : '');
  return out;
}

// ---- 命令实现 ----

function getState(root?: string) {
  const cfg = loadConfig();
  const resolvedRoot = resolveRoot(root);
  return {
    agent: AGENT_NAME,
    activeScene: cfg.active_scene,
    mode: cfg.mode,
    link: cfg.link,
    shareRegistry: cfg.share_registry,
    activeHarness: cfg.active_harness ?? null,
    scenes: Object.keys(cfg.scenes),
    harnesses: cfg.harnesses ?? {},
    mcpCount: Object.keys(cfg.mcp ?? {}).length,
    projectRoot: resolvedRoot ?? null,
    hasProject: hasProjectConfig(resolvedRoot),
  };
}

function listSkillsApi(root?: string) {
  const cfg = loadConfig();
  const ctx = computeContext(cfg, root);
  const registry = listSkills();
  const subscribed = new Set(
    [...ctx.globalSkills, ...ctx.projectSkills].map((s) => `${s.name}@${s.version}`),
  );
  return {
    global: ctx.globalSkills.map((s) => ({ name: s.name, version: s.version, scope: s.scope })),
    project: ctx.projectSkills.map((s) => ({ name: s.name, version: s.version, scope: s.scope })),
    effective: ctx.effectiveSkills.map((s) => ({ name: s.name, version: s.version, scope: s.scope })),
    warnings: ctx.warnings,
    errors: ctx.errors,
    registry: registry.map((s) => ({
      name: s.name,
      version: s.version,
      subscribed: subscribed.has(`${s.name}@${s.version}`),
    })),
  };
}

function addSkillApi(name: string, project: boolean, scene: string, root?: string) {
  if (project) {
    const r = resolveRoot(root);
    if (!r) return { error: '当前目录未识别到项目根目录。' };
    const cfg = loadProjectConfig(r);
    if (!cfg.scenes[scene]) cfg.scenes[scene] = { project: [] };
    if (!cfg.scenes[scene].project.includes(name)) cfg.scenes[scene].project.push(name);
    saveProjectConfig(r, cfg);
    return { logs: [`已添加 ${name} 到项目场景 ${scene}`], sync: runSyncApi({ prune: false, dryRun: false, projectOnly: true }, r) };
  }
  const cfg = loadConfig();
  if (!cfg.scenes[scene]) cfg.scenes[scene] = { global: [] };
  if (!cfg.scenes[scene].global.includes(name)) cfg.scenes[scene].global.push(name);
  saveConfig(cfg);
  return { logs: [`已添加 ${name} 到全局场景 ${scene}`], sync: runSyncApi({ prune: false, dryRun: false, globalOnly: true }) };
}

function removeSkillApi(name: string, project: boolean, scene: string, root?: string) {
  if (project) {
    const r = resolveRoot(root);
    if (!r) return { error: '当前目录未识别到项目根目录。' };
    const cfg = loadProjectConfig(r);
    if (cfg.scenes[scene]) cfg.scenes[scene].project = cfg.scenes[scene].project.filter((i) => i !== name);
    saveProjectConfig(r, cfg);
    return { logs: [`已从项目场景 ${scene} 移除 ${name}`], sync: runSyncApi({ prune: false, dryRun: false, projectOnly: true }, r) };
  }
  const cfg = loadConfig();
  if (cfg.scenes[scene]) cfg.scenes[scene].global = cfg.scenes[scene].global.filter((i) => i !== name);
  saveConfig(cfg);
  return { logs: [`已从全局场景 ${scene} 移除 ${name}`], sync: runSyncApi({ prune: false, dryRun: false, globalOnly: true }) };
}

function whyApi(name: string, root?: string) {
  const cfg = loadConfig();
  const ctx = computeContext(cfg, root);
  const hits = [...ctx.globalSkills, ...ctx.projectSkills].filter((s) => s.name === name);
  return {
    hits: hits.map((h) => ({
      name: h.name,
      version: h.version,
      scope: h.scope,
      sourceConfig: h.sourceConfig ?? null,
      dir: h.dir,
      dependsOn: h.dependsOn,
    })),
  };
}

function initApi(apply: boolean, projectOnly: boolean, root?: string) {
  const r = projectOnly ? resolveRoot(root) : undefined;
  if (projectOnly && !r) return { error: '当前目录未识别到项目根目录。' };
  const source = projectOnly && r ? projectViewDir(r) : VIEW_DIR;
  const plans = planMigrate(source);
  const reg = resolveRegistryDir();
  const logs: string[] = [];
  logs.push(`扫描来源: ${source}`);
  logs.push(`注册表目标: ${reg}`);
  logs.push(`发现 ${plans.length} 个${projectOnly ? '项目' : '全局'}技能可迁入注册表：`);
  if (plans.length === 0) {
    logs.push('未发现包含 SKILL.md 的技能目录。请确认扫描来源路径，或使用 --project 扫描当前项目视图。');
  }
  if (!apply) {
    plans.forEach((p) => logs.push(`  ${p.exists ? '(已存在)' : '(待复制)'} ${p.name}@${p.version}`));
    logs.push('预览模式（未改动）。确认无误后执行 apply:true。');
    return { logs };
  }
  ensureRegistry();
  if (!projectOnly && !existsSync(CONFIG_PATH)) {
    saveConfig({ active_scene: 'general', mode: 'lenient', link: 'symlink', share_registry: true, scenes: { general: { global: [] } } });
    logs.push(`已创建配置 ${CONFIG_PATH}`);
  }
  runMigrate(plans, false).forEach((l) => logs.push(l));
  migrateLegacyRegistries(false).forEach((l) => logs.push(l));
  if (projectOnly && r && !existsSync(projectConfigPath(r))) {
    saveProjectConfig(r, {
      name: r.split('/').pop(),
      inherit_global: true,
      scenes: { [loadConfig().active_scene]: { project: plans.map((p) => `${p.name}@${p.version}`) } },
    });
    logs.push('已创建项目 .skills.toml');
  }
  logs.push(`已吸入注册表 ${reg}`);
  return { logs };
}

function harnessUseApi(name: string, dryRun: boolean, root?: string) {
  const cfg = loadConfig();
  const harness = cfg.harnesses?.[name];
  if (!harness) return { error: `harness ${name} 不存在。` };
  const steps: Array<{ label: string; actions?: string[]; warnings?: string[]; errors?: string[]; logs?: string[] }> = [];

  if (dryRun) {
    steps.push({ label: '切换场景', actions: [`[dry-run] 将切换到场景 ${harness.scene}`] });
  } else {
    if (cfg.scenes[harness.scene]) {
      cfg.active_scene = harness.scene;
      cfg.active_harness = name;
    } else {
      cfg.active_harness = name;
    }
    saveConfig(cfg);
    steps.push({ label: '切换场景', actions: [`已切换到场景 ${harness.scene}（harness ${name}）`] });
  }
  const sync = runSyncApi({ prune: false, dryRun }, root);
  steps.push({ label: '技能视图同步', logs: sync.logs, warnings: sync.warnings, errors: sync.errors });

  const profile = AGENT_PROFILE;
  const { mcpTarget, modelTarget } = harnessTargets(profile, root);
  if (harness.mcp.length) {
    if (mcpTarget) {
      steps.push({ label: 'MCP 投影', ...projectMcp({ name, definitions: cfg.mcp ?? {}, enabled: harness.mcp, profile, target: mcpTarget, dryRun }) });
    } else {
      steps.push({ label: 'MCP 投影', warnings: [`agent ${profile.name} 未配置 MCP 投影路径，跳过`], actions: [] });
    }
  }
  if (harness.model) {
    steps.push({ label: '模型投影', ...projectModel({ name, model: harness.model, profile, target: modelTarget, dryRun }) });
  }
  return { steps };
}

function mcpAddApi(def: any) {
  const cfg = loadConfig();
  cfg.mcp = cfg.mcp ?? {};
  if (cfg.mcp[def.name]) return { error: `MCP 定义 ${def.name} 已存在。` };
  const out: MCPDefinition = {
    name: def.name,
    type: def.type === 'remote' ? 'remote' : 'stdio',
    command: def.command,
    args: def.args,
    env: def.env,
    url: def.url,
    headers: def.headers,
    description: def.description,
  };
  cfg.mcp[def.name] = out;
  saveConfig(cfg);
  return { ok: true, def: out };
}

export function dispatch(method: string, params: Record<string, any> = {}): ApiResult {
  try {
    const root = params.projectRoot as string | undefined;
    switch (method) {
      case 'getState':
        return { ok: true, data: getState(root) };
      case 'getAgents':
        return { ok: true, data: { current: AGENT_NAME, profiles: allProfiles().map((p) => p.name) } };
      case 'setScene': {
        const cfg = loadConfig();
        if (!cfg.scenes[params.scene]) cfg.scenes[params.scene] = { global: [] };
        cfg.active_scene = params.scene;
        saveConfig(cfg);
        return { ok: true, data: { activeScene: cfg.active_scene } };
      }
      case 'addScene': {
        const cfg = loadConfig();
        if (cfg.scenes[params.name]) return { ok: false, error: `场景 ${params.name} 已存在。` };
        cfg.scenes[params.name] = { global: [] };
        saveConfig(cfg);
        return { ok: true };
      }
      case 'removeScene': {
        const cfg = loadConfig();
        delete cfg.scenes[params.name];
        saveConfig(cfg);
        return { ok: true };
      }
      case 'setMode': {
        const cfg = loadConfig();
        cfg.mode = params.mode === 'strict' ? 'strict' : 'lenient';
        saveConfig(cfg);
        return { ok: true };
      }
      case 'setLink': {
        const cfg = loadConfig();
        cfg.link = params.link === 'copy' ? 'copy' : 'symlink';
        saveConfig(cfg);
        return { ok: true };
      }
      case 'setShareRegistry': {
        const cfg = loadConfig();
        cfg.share_registry = Boolean(params.value);
        saveConfig(cfg);
        return { ok: true };
      }
      case 'init':
        return { ok: true, data: initApi(Boolean(params.apply), Boolean(params.projectOnly), root) };
      case 'listSkills':
        return { ok: true, data: listSkillsApi(root) };
      case 'addSkill': {
        const r = addSkillApi(params.name, Boolean(params.project), params.scene ?? 'general', root) as any;
        if (r.error) return { ok: false, error: r.error };
        return { ok: true, data: r };
      }
      case 'removeSkill':
        return { ok: true, data: removeSkillApi(params.name, Boolean(params.project), params.scene ?? 'general', root) };
      case 'sync':
        return {
          ok: true,
          data: runSyncApi(
            {
              prune: Boolean(params.prune),
              dryRun: Boolean(params.dryRun),
              globalOnly: Boolean(params.globalOnly),
              projectOnly: Boolean(params.projectOnly),
              restore: params.restore as string | undefined,
            },
            root,
          ),
        };
      case 'why':
        return { ok: true, data: whyApi(params.name, root) };
      case 'doctor':
        return { ok: true, data: { findings: doctor() } };
      case 'storePrune': {
        const cfg = loadConfig();
        const referenced = new Set<string>();
        for (const scene of Object.values(cfg.scenes)) {
          resolveContext(scene.global, [], cfg.mode)
            .globalSkills.forEach((s) => referenced.add(`${s.name}@${s.version}`));
        }
        const r = resolveRoot(root);
        if (r && hasProjectConfig(r)) {
          const pc = loadProjectConfig(r);
          for (const scene of Object.values(pc.scenes)) {
            resolveContext([], scene.project, cfg.mode)
              .projectSkills.forEach((s) => referenced.add(`${s.name}@${s.version}`));
          }
        }
        const orphans = listSkills().filter((s) => !referenced.has(`${s.name}@${s.version}`));
        return {
          ok: true,
          data: {
            orphans: orphans.map((o) => ({ name: o.name, version: o.version, path: join(resolveRegistryDir(), o.name, o.version) })),
            dryRun: Boolean(params.dryRun),
          },
        };
      }
      case 'harnessList': {
        const cfg = loadConfig();
        return {
          ok: true,
          data: {
            active: cfg.active_harness ?? null,
            harnesses: Object.entries(cfg.harnesses ?? {}).map(([hname, h]) => ({
              name: hname,
              scene: h.scene,
              mcp: h.mcp,
              model: h.model ?? null,
            })),
          },
        };
      }
      case 'harnessUse': {
        const r = harnessUseApi(params.name, Boolean(params.dryRun), root) as any;
        if (r.error) return { ok: false, error: r.error };
        return { ok: true, data: r };
      }
      case 'harnessAdd': {
        const cfg = loadConfig();
        if (cfg.harnesses?.[params.name]) return { ok: false, error: `harness ${params.name} 已存在。` };
        cfg.harnesses = cfg.harnesses ?? {};
        cfg.harnesses[params.name] = { scene: params.scene ?? cfg.active_scene, mcp: [], model: undefined };
        saveConfig(cfg);
        return { ok: true };
      }
      case 'harnessRemove': {
        const cfg = loadConfig();
        if (!cfg.harnesses?.[params.name]) return { ok: false, error: `harness ${params.name} 不存在。` };
        delete cfg.harnesses[params.name];
        if (cfg.active_harness === params.name) cfg.active_harness = undefined;
        saveConfig(cfg);
        return { ok: true };
      }
      case 'harnessSetModel': {
        const cfg = loadConfig();
        if (!cfg.harnesses?.[params.name]) return { ok: false, error: `harness ${params.name} 不存在。` };
        cfg.harnesses[params.name].model = params.model;
        saveConfig(cfg);
        return { ok: true };
      }
      case 'harnessSetScene': {
        const cfg = loadConfig();
        if (!cfg.harnesses?.[params.name]) return { ok: false, error: `harness ${params.name} 不存在。` };
        cfg.harnesses[params.name].scene = params.scene;
        saveConfig(cfg);
        return { ok: true };
      }
      case 'harnessAddMcp': {
        const cfg = loadConfig();
        const h = cfg.harnesses?.[params.name];
        if (!h) return { ok: false, error: `harness ${params.name} 不存在。` };
        if (!cfg.mcp?.[params.mcpName]) return { ok: false, error: `MCP 定义 ${params.mcpName} 未注册，请先 mcp add。` };
        if (!h.mcp.includes(params.mcpName)) h.mcp.push(params.mcpName);
        saveConfig(cfg);
        return { ok: true };
      }
      case 'harnessRemoveMcp': {
        const cfg = loadConfig();
        const h = cfg.harnesses?.[params.name];
        if (!h) return { ok: false, error: `harness ${params.name} 不存在。` };
        h.mcp = h.mcp.filter((m) => m !== params.mcpName);
        saveConfig(cfg);
        return { ok: true };
      }
      case 'harnessRestore': {
        let lock: ReturnType<typeof readHarnessLock>;
        try {
          lock = readHarnessLock();
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : String(e) };
        }
        if (!lock || lock.harness !== params.name) return { ok: false, error: `未找到 harness ${params.name} 的投影记录。` };
        const logs: string[] = [];
        let restored = false;
        if (lock.mcpBackup && lock.mcpFile) {
          harnessRestore(lock.mcpBackup, lock.mcpFile).forEach((l) => logs.push(l));
          restored = true;
        }
        if (lock.modelBackup && lock.modelFile) {
          harnessRestore(lock.modelBackup, lock.modelFile).forEach((l) => logs.push(l));
          restored = true;
        }
        if (!restored) logs.push(`harness ${params.name} 没有可恢复的投影备份。`);
        return { ok: true, data: { logs } };
      }
      case 'mcpList': {
        const cfg = loadConfig();
        return {
          ok: true,
          data: Object.values(cfg.mcp ?? {}).map((d) => ({
            name: d.name,
            type: d.type,
            detail: d.type === 'remote' ? d.url ?? '' : `${d.command ?? ''} ${(d.args ?? []).join(' ')}`.trim(),
          })),
        };
      }
      case 'mcpAdd':
        return { ok: true, data: mcpAddApi(params) };
      case 'mcpRemove': {
        const cfg = loadConfig();
        if (!cfg.mcp?.[params.name]) return { ok: false, error: `MCP 定义 ${params.name} 不存在。` };
        delete cfg.mcp[params.name];
        saveConfig(cfg);
        return { ok: true };
      }
      default:
        return { ok: false, error: `未知方法: ${method}` };
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

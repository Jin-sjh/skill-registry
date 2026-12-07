#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { AGENT_NAME, AGENT_PROFILE } from './agent.js';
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
} from './config.js';
import {
  ensureRegistry,
  listSkills,
  migrateLegacyRegistries,
  planMigrate,
  runMigrate,
} from './registry.js';
import { allProfiles } from './profiles.js';
import { resolveContext } from './resolver.js';
import { backupView, materialize, restoreView } from './materialize.js';
import { writeLock, readHarnessLock } from './lock.js';
import { hashSkillDir } from './crypto.js';
import { doctor } from './doctor.js';
import { harnessRestore, projectMcp, projectModel } from './harness.js';
import type { ProjectResult } from './harness.js';
import type { AgentProfile } from './profiles.js';
import type { MCPDefinition, ResolvedSkill } from './types.js';

function log(...args: unknown[]): void {
  console.log(...args);
}

function err(...args: unknown[]): void {
  console.error(...args);
}

function firstPositional(flags: string[]): string | undefined {
  return flags.find((flag) => !flag.startsWith('--'));
}

function hasProjectConfig(root: string | undefined): root is string {
  return Boolean(root && existsSync(projectConfigPath(root)));
}

function lockEntries(skills: ResolvedSkill[], scene: string) {
  return skills.map((skill) => ({
    name: skill.name,
    version: skill.version,
    hash: hashSkillDir(skill.dir),
    scene,
    scope: skill.scope,
    sourceConfig: skill.sourceConfig,
  }));
}

function syncView(
  skills: ResolvedSkill[],
  viewDir: string,
  link: 'symlink' | 'copy',
  prune: boolean,
  dryRun: boolean,
  label: string,
): void {
  if (!dryRun) {
    const backup = backupView(viewDir);
    if (backup) log(`已备份${label}视图 ->`, backup);
  }
  for (const action of materialize(skills, link, prune, dryRun, viewDir, AGENT_PROFILE.skillMarker, AGENT_PROFILE.linkStyle)) {
    log(action);
  }
}

function runSync(opts: {
  prune: boolean;
  dryRun: boolean;
  globalOnly?: boolean;
  projectOnly?: boolean;
  restore?: string;
}): void {
  if (opts.restore) {
    const root = findProjectRoot();
    const target = opts.projectOnly && root ? projectViewDir(root) : VIEW_DIR;
    restoreView(opts.restore, target).forEach(log);
    return;
  }

  const cfg = loadConfig();
  const root = findProjectRoot();
  const shouldGlobal = !opts.projectOnly;
  const shouldProject = !opts.globalOnly && hasProjectConfig(root);

  if (opts.projectOnly && !hasProjectConfig(root)) {
    err('当前目录未找到 .skills.toml，无法同步项目视图。');
    return;
  }

  const projectCfg = root ? loadProjectConfig(root) : undefined;
  const context = resolveContext(
    activeGlobalEnabled(cfg),
    root && projectCfg ? activeProjectEnabled(projectCfg, cfg.active_scene) : [],
    cfg.mode,
    undefined,
    {
      global: CONFIG_PATH,
      project: root ? projectConfigPath(root) : undefined,
    },
  );

  context.warnings.forEach((warning) => log('⚠️', warning));
  if (context.errors.length) {
    context.errors.forEach((error) => err('❌', error));
    err('存在错误，未物化任何视图。');
    return;
  }

  if (shouldGlobal) {
    syncView(context.globalSkills, VIEW_DIR, cfg.link, opts.prune, opts.dryRun, '全局');
    if (!opts.dryRun) {
      writeLock(
        lockEntries(context.globalSkills, cfg.active_scene),
        cfg.active_scene,
        cfg.mode,
        LOCK_PATH,
        'global',
      );
    }
  }

  if (shouldProject && root && projectCfg) {
    const view = projectViewDir(root);
    syncView(context.projectSkills, view, cfg.link, opts.prune, opts.dryRun, '项目');
    if (!opts.dryRun) {
      writeLock(
        lockEntries(context.projectSkills, cfg.active_scene),
        cfg.active_scene,
        cfg.mode,
        projectLockPath(root),
        'project',
        root,
      );
    }
  }

  if (!opts.dryRun) {
    log(
      `✓ 已同步场景 ${cfg.active_scene}` +
        (shouldGlobal ? `：全局 ${context.globalSkills.length} 个` : '') +
        (shouldProject ? `，项目 ${context.projectSkills.length} 个` : ''),
    );
  }
}

function cmdInit(apply: boolean, projectOnly: boolean): void {
  const root = projectOnly ? findProjectRoot() : undefined;
  if (projectOnly && !root) {
    err('当前目录未识别到项目根目录。');
    return;
  }
  const source = projectOnly && root ? projectViewDir(root) : VIEW_DIR;
  const plans = planMigrate(source);
  const reg = resolveRegistryDir();
  log(`扫描来源: ${source}`);
  log(`注册表目标: ${reg}`);
  log(`发现 ${plans.length} 个${projectOnly ? '项目' : '全局'}技能可迁入注册表：`);
  if (plans.length === 0) {
    log('未发现包含 SKILL.md 的技能目录。请确认扫描来源路径，或使用 --project 扫描当前项目视图。');
  }
  if (!apply) {
    plans.forEach((plan) =>
      log(`  ${plan.exists ? '(已存在)' : '(待复制)'} ${plan.name}@${plan.version}`),
    );
    log('预览模式（未改动）。确认无误后执行 --apply。');
    return;
  }
  ensureRegistry();
  if (!projectOnly && !existsSync(CONFIG_PATH)) {
    saveConfig({
      active_scene: 'general',
      mode: 'lenient',
      link: 'symlink',
      share_registry: true,
      scenes: { general: { global: [] } },
    });
    log('已创建配置', CONFIG_PATH);
  }
  runMigrate(plans, false).forEach(log);
  // 共享模式（默认）：把各 agent 专属 registry 存量并表到共享 registry
  migrateLegacyRegistries(false).forEach(log);
  if (projectOnly && root && !existsSync(projectConfigPath(root))) {
    saveProjectConfig(root, {
      name: root.split('/').pop(),
      inherit_global: true,
      scenes: { [loadConfig().active_scene]: { project: plans.map((p) => `${p.name}@${p.version}`) } },
    });
    log('已创建项目 .skills.toml');
  }
  log(`✓ 已吸入注册表 ${reg}`);
}

function cmdUse(scene: string | undefined): void {
  if (!scene) {
    err('用法: skills use <scene>');
    return;
  }
  const cfg = loadConfig();
  if (!cfg.scenes[scene]) cfg.scenes[scene] = { global: [] };
  cfg.active_scene = scene;
  saveConfig(cfg);
  log('已切换到统一场景', scene);
  runSync({ prune: false, dryRun: false });
}

function cmdAdd(name: string | undefined, flags: string[]): void {
  if (!name) {
    err('用法: skills add <name> [--project] [--scene <scene>]');
    return;
  }
  const project = flags.includes('--project');
  const sceneFlag = flags.indexOf('--scene');
  const scene = sceneFlag >= 0 ? flags[sceneFlag + 1] : loadConfig().active_scene;
  const root = project ? findProjectRoot() : undefined;
  if (project && !root) {
    err('当前目录未识别到项目根目录。');
    return;
  }

  if (project && root) {
    const cfg = loadProjectConfig(root);
    if (!cfg.scenes[scene]) cfg.scenes[scene] = { project: [] };
    if (!cfg.scenes[scene].project.includes(name)) cfg.scenes[scene].project.push(name);
    saveProjectConfig(root, cfg);
    log(`已添加 ${name} 到项目场景 ${scene}`);
    runSync({ prune: false, dryRun: false, projectOnly: true });
    return;
  }

  const cfg = loadConfig();
  if (!cfg.scenes[scene]) cfg.scenes[scene] = { global: [] };
  if (!cfg.scenes[scene].global.includes(name)) cfg.scenes[scene].global.push(name);
  saveConfig(cfg);
  log(`已添加 ${name} 到全局场景 ${scene}`);
  runSync({ prune: false, dryRun: false, globalOnly: true });
}

function cmdRemove(name: string | undefined, flags: string[]): void {
  if (!name) {
    err('用法: skills remove <name> [--project] [--scene <scene>]');
    return;
  }
  const project = flags.includes('--project');
  const sceneFlag = flags.indexOf('--scene');
  const scene = sceneFlag >= 0 ? flags[sceneFlag + 1] : loadConfig().active_scene;
  const root = project ? findProjectRoot() : undefined;
  if (project && !root) {
    err('当前目录未识别到项目根目录。');
    return;
  }

  if (project && root) {
    const cfg = loadProjectConfig(root);
    if (cfg.scenes[scene]) {
      cfg.scenes[scene].project = cfg.scenes[scene].project.filter((item) => item !== name);
      saveProjectConfig(root, cfg);
    }
    log(`已从项目场景 ${scene} 移除 ${name}`);
    runSync({ prune: false, dryRun: false, projectOnly: true });
    return;
  }

  const cfg = loadConfig();
  if (cfg.scenes[scene]) {
    cfg.scenes[scene].global = cfg.scenes[scene].global.filter((item) => item !== name);
    saveConfig(cfg);
  }
  log(`已从全局场景 ${scene} 移除 ${name}`);
  runSync({ prune: false, dryRun: false, globalOnly: true });
}

function cmdList(): void {
  const cfg = loadConfig();
  const root = findProjectRoot();
  const projectCfg = root && hasProjectConfig(root) ? loadProjectConfig(root) : undefined;
  const context = resolveContext(
    activeGlobalEnabled(cfg),
    root && projectCfg ? activeProjectEnabled(projectCfg, cfg.active_scene) : [],
    cfg.mode,
  );
  log(`agent: ${AGENT_NAME}  场景: ${cfg.active_scene}  模式: ${cfg.mode}`);
  log(`全局技能 (${context.globalSkills.length})：`);
  context.globalSkills.forEach((skill) => log(`  ${skill.name}@${skill.version}`));
  log(`项目技能 (${context.projectSkills.length})：`);
  context.projectSkills.forEach((skill) => log(`  ${skill.name}@${skill.version}`));
  log(`最终有效技能 (${context.effectiveSkills.length})：`);
  context.effectiveSkills.forEach((skill) => log(`  ${skill.name}@${skill.version} [${skill.scope}]`));
  context.warnings.forEach((warning) => log('⚠️', warning));
}

function cmdWhy(name: string | undefined): void {
  if (!name) {
    err('用法: skills why <name>');
    return;
  }
  const cfg = loadConfig();
  const root = findProjectRoot();
  const projectCfg = root && hasProjectConfig(root) ? loadProjectConfig(root) : undefined;
  const context = resolveContext(
    activeGlobalEnabled(cfg),
    root && projectCfg ? activeProjectEnabled(projectCfg, cfg.active_scene) : [],
    cfg.mode,
  );
  const hits = [...context.globalSkills, ...context.projectSkills].filter((skill) => skill.name === name);
  if (!hits.length) {
    err(`当前场景未解析出 ${name}`);
    return;
  }
  hits.forEach((hit) => {
    log(`${hit.name}@${hit.version} [${hit.scope}]`);
    log(`  来源配置: ${hit.sourceConfig ?? '(未知)'}`);
    log(`  路径: ${hit.dir}`);
    log(`  depends_on: ${hit.dependsOn.join(', ') || '(无)'}`);
  });
}

function cmdDoctor(): void {
  const findings = doctor();
  if (!findings.length) {
    log('✓ 未检测到未声明的跨技能引用。');
    return;
  }
  log(`发现 ${findings.length} 个技能可能缺少 depends_on 声明：`);
  for (const finding of findings) {
    log(`  ${finding.skill}@${finding.version} 建议声明: ${finding.suggested.join(', ')}`);
  }
  log('（best-effort 静态扫描，动态调用可能漏检，请人工 review）');
}

function cmdStorePrune(dryRun: boolean): void {
  const cfg = loadConfig();
  const referenced = new Set<string>();
  for (const scene of Object.values(cfg.scenes)) {
    const context = resolveContext(scene.global, [], cfg.mode);
    context.globalSkills.forEach((skill) => referenced.add(`${skill.name}@${skill.version}`));
  }
  const root = findProjectRoot();
  if (root && hasProjectConfig(root)) {
    const projectCfg = loadProjectConfig(root);
    for (const scene of Object.values(projectCfg.scenes)) {
      const context = resolveContext([], scene.project, cfg.mode);
      context.projectSkills.forEach((skill) => referenced.add(`${skill.name}@${skill.version}`));
    }
  }
  const orphans = listSkills().filter((skill) => !referenced.has(`${skill.name}@${skill.version}`));
  if (!orphans.length) {
    log('✓ 当前配置可见范围内无孤立版本。');
    return;
  }
  log(`发现 ${orphans.length} 个未被当前全局/项目配置引用的版本：`);
  for (const orphan of orphans) {
    const path = join(resolveRegistryDir(), orphan.name, orphan.version);
    if (dryRun) log(`[dry-run] 将移除 ${path}`);
    else log(`待移除（安全起见请使用明确清理流程） ${path}`);
  }
}

// ---- harness / mcp 子命令 ----

function outputResult(r: ProjectResult): void {
  r.actions.forEach((a) => log(a));
  r.warnings.forEach((w) => log('⚠️', w));
  r.errors.forEach((e) => err('❌', e));
}

function flagVal(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

// 计算 harness 投影目标路径：项目级（有 .skills.toml 的项目根）优先，否则用户级。
function harnessTargets(profile: AgentProfile, root?: string): { mcpTarget?: string; modelTarget?: string } {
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

function cmdHarnessUse(name: string | undefined, args: string[]): void {
  if (!name) {
    err('用法: skills harness use <name> [--dry-run]');
    return;
  }
  const dryRun = args.includes('--dry-run');
  const cfg = loadConfig();
  const harness = cfg.harnesses?.[name];
  if (!harness) {
    err(`harness ${name} 不存在。可用 skills harness list 查看，skills harness add <name> 创建。`);
    return;
  }

  // 1) 切 scene（技能视图沿用现有 sync，prune=false 语义不变）
  if (dryRun) {
    log(`[dry-run] 将切换到场景 ${harness.scene}（harness ${name}）`);
  } else if (cfg.scenes[harness.scene]) {
    cfg.active_scene = harness.scene;
    cfg.active_harness = name;
    saveConfig(cfg);
    log(`已切换到统一场景 ${harness.scene}（harness ${name}）`);
  } else {
    cfg.active_harness = name;
    saveConfig(cfg);
    log(`⚠️  harness ${name} 引用的场景 ${harness.scene} 不存在，技能视图保持现状`);
  }
  runSync({ prune: false, dryRun });

  // 2) MCP 投影
  const profile = AGENT_PROFILE;
  const { mcpTarget, modelTarget } = harnessTargets(profile, findProjectRoot());
  if (harness.mcp.length) {
    if (mcpTarget) {
      outputResult(projectMcp({
        name,
        definitions: cfg.mcp ?? {},
        enabled: harness.mcp,
        profile,
        target: mcpTarget,
        dryRun,
      }));
    } else {
      log(`⚠️  agent ${profile.name} 未配置 MCP 投影路径，跳过 MCP 投影`);
    }
  }

  // 3) 模型投影
  if (harness.model) {
    outputResult(projectModel({ name, model: harness.model, profile, target: modelTarget, dryRun }));
  }

  // 4) 生效提示
  if (!dryRun) {
    if (profile.name === 'codebuddy' || profile.name === 'workbuddy') {
      log('提示：CodeBuddy models.json 变更约 1 秒后热重载；.mcp.json 变更后建议重启会话确认生效。');
    } else if (profile.name === 'claude-code') {
      log('提示：Claude Code settings.json 变更后需重启会话或运行 /doctor 确认。');
    }
  }
}

function cmdHarnessList(): void {
  const cfg = loadConfig();
  log(`active_harness: ${cfg.active_harness ?? '(未设置)'}`);
  const names = Object.keys(cfg.harnesses ?? {});
  if (names.length === 0) {
    log('（暂无 harness。用 skills harness add <name> [--scene <s>] 创建。）');
    return;
  }
  for (const hname of names) {
    const h = cfg.harnesses![hname];
    const mark = cfg.active_harness === hname ? '*' : ' ';
    const mcp = h.mcp.length ? h.mcp.join(', ') : '-';
    log(`${mark} ${hname}: scene=${h.scene}  mcp=[${mcp}]  model=${h.model ?? '-'}`);
  }
}

function cmdHarnessAdd(name: string | undefined, args: string[]): void {
  if (!name) {
    err('用法: skills harness add <name> [--scene <s>]');
    return;
  }
  const cfg = loadConfig();
  if (cfg.harnesses?.[name]) {
    err(`harness ${name} 已存在。`);
    return;
  }
  const scene = flagVal(args, '--scene') ?? cfg.active_scene;
  cfg.harnesses = cfg.harnesses ?? {};
  cfg.harnesses[name] = { scene, mcp: [], model: undefined };
  saveConfig(cfg);
  log(`已创建 harness ${name}（scene=${scene}，MCP/模型待配置）`);
}

function cmdHarnessRemove(name: string | undefined): void {
  if (!name) {
    err('用法: skills harness remove <name>');
    return;
  }
  const cfg = loadConfig();
  if (!cfg.harnesses?.[name]) {
    err(`harness ${name} 不存在。`);
    return;
  }
  delete cfg.harnesses[name];
  if (cfg.active_harness === name) cfg.active_harness = undefined;
  saveConfig(cfg);
  log(`已删除 harness ${name}（MCP 定义库与 scene 不受影响）`);
}

function cmdHarnessSetModel(name: string | undefined, args: string[]): void {
  if (!name || !args[0]) {
    err('用法: skills harness set-model <name> <model>');
    return;
  }
  const cfg = loadConfig();
  if (!cfg.harnesses?.[name]) {
    err(`harness ${name} 不存在。`);
    return;
  }
  cfg.harnesses[name].model = args[0];
  saveConfig(cfg);
  log(`harness ${name} 模型设为 ${args[0]}`);
}

function cmdHarnessSetScene(name: string | undefined, args: string[]): void {
  if (!name) {
    err('用法: skills harness set <name> --scene <s>');
    return;
  }
  const scene = flagVal(args, '--scene');
  if (!scene) {
    err('用法: skills harness set <name> --scene <s>');
    return;
  }
  const cfg = loadConfig();
  if (!cfg.harnesses?.[name]) {
    err(`harness ${name} 不存在。`);
    return;
  }
  cfg.harnesses[name].scene = scene;
  saveConfig(cfg);
  log(`harness ${name} 绑定场景设为 ${scene}`);
}

function cmdHarnessAddMcp(name: string | undefined, args: string[]): void {
  if (!name) {
    err('用法: skills harness add-mcp <name> --mcp <m>');
    return;
  }
  const mcpName = flagVal(args, '--mcp');
  if (!mcpName) {
    err('用法: skills harness add-mcp <name> --mcp <m>');
    return;
  }
  const cfg = loadConfig();
  const h = cfg.harnesses?.[name];
  if (!h) {
    err(`harness ${name} 不存在。`);
    return;
  }
  if (!cfg.mcp?.[mcpName]) log(`⚠️  MCP 定义 ${mcpName} 未注册，请先 skills mcp add ${mcpName}`);
  if (!h.mcp.includes(mcpName)) h.mcp.push(mcpName);
  saveConfig(cfg);
  log(`harness ${name} 已加入 MCP server ${mcpName}（下次 harness use 生效）`);
}

function cmdHarnessRemoveMcp(name: string | undefined, args: string[]): void {
  if (!name) {
    err('用法: skills harness remove-mcp <name> --mcp <m>');
    return;
  }
  const mcpName = flagVal(args, '--mcp');
  if (!mcpName) {
    err('用法: skills harness remove-mcp <name> --mcp <m>');
    return;
  }
  const cfg = loadConfig();
  const h = cfg.harnesses?.[name];
  if (!h) {
    err(`harness ${name} 不存在。`);
    return;
  }
  h.mcp = h.mcp.filter((m) => m !== mcpName);
  saveConfig(cfg);
  log(`harness ${name} 已移除 MCP server ${mcpName}（下次 harness use 生效）`);
}

function cmdHarnessRestore(name: string | undefined): void {
  if (!name) {
    err('用法: skills harness restore <name>');
    return;
  }
  let lock: ReturnType<typeof readHarnessLock>;
  try {
    lock = readHarnessLock();
  } catch (e) {
    err('❌', e instanceof Error ? e.message : String(e));
    return;
  }
  if (!lock || lock.harness !== name) {
    err(`未找到 harness ${name} 的投影记录。`);
    return;
  }
  let restored = false;
  if (lock.mcpBackup && lock.mcpFile) {
    harnessRestore(lock.mcpBackup, lock.mcpFile).forEach(log);
    restored = true;
  }
  if (lock.modelBackup && lock.modelFile) {
    harnessRestore(lock.modelBackup, lock.modelFile).forEach(log);
    restored = true;
  }
  if (!restored) {
    if (lock.mcpFile || lock.modelFile) {
      log(`harness ${name} 的投影无备份记录（投影时目标文件原本不存在，未产生备份）。`);
      log(`如需清理，请手动处理: ${[lock.mcpFile, lock.modelFile].filter(Boolean).join(', ')}`);
    } else {
      log(`harness ${name} 没有可恢复的投影备份。`);
    }
  }
}

function cmdHarness(sub: string | undefined, args: string[]): void {
  switch (sub) {
    case 'list':
      cmdHarnessList();
      break;
    case 'use':
      cmdHarnessUse(args[0], args.slice(1));
      break;
    case 'add':
      cmdHarnessAdd(args[0], args.slice(1));
      break;
    case 'remove':
      cmdHarnessRemove(args[0]);
      break;
    case 'set-model':
      cmdHarnessSetModel(args[0], args.slice(1));
      break;
    case 'set':
      cmdHarnessSetScene(args[0], args.slice(1));
      break;
    case 'add-mcp':
      cmdHarnessAddMcp(args[0], args.slice(1));
      break;
    case 'remove-mcp':
      cmdHarnessRemoveMcp(args[0], args.slice(1));
      break;
    case 'restore':
      cmdHarnessRestore(args[0]);
      break;
    default:
      log('harness 子命令:');
      log('  list                  列出全部 harness 与当前激活项');
      log('  use <name> [--dry-run] 切换环境（切 scene + 投影 MCP + 投影模型）');
      log('  add <name> [--scene <s>] 新建 harness（绑定场景）');
      log('  remove <name>          删除 harness（不动 MCP 定义库与 scene）');
      log('  set-model <name> <model> 设置期望模型');
      log('  set <name> --scene <s>  修改绑定的场景');
      log('  add-mcp <name> --mcp <m> 加入 MCP 启用列表');
      log('  remove-mcp <name> --mcp <m> 从启用列表移除');
      log('  restore <name>         按投影记录回滚 MCP/模型配置');
  }
}

function cmdMcpAdd(name: string | undefined, args: string[]): void {
  if (!name) {
    err('用法: skills mcp add <name> --type stdio --command npx --args a,b [--env K=V,K2=V2] [--description <desc>]');
    err('       skills mcp add <name> --type remote --url <url>');
    return;
  }
  const cfg = loadConfig();
  cfg.mcp = cfg.mcp ?? {};
  if (cfg.mcp[name]) {
    err(`MCP 定义 ${name} 已存在。`);
    return;
  }
  const type = flagVal(args, '--type') === 'remote' ? 'remote' : 'stdio';
  const def: MCPDefinition = { name, type };
  if (type === 'remote') {
    def.url = flagVal(args, '--url');
    if (!def.url) {
      err('remote 类型需要 --url。');
      return;
    }
  } else {
    def.command = flagVal(args, '--command');
    if (!def.command) {
      err('stdio 类型需要 --command。');
      return;
    }
    const argsStr = flagVal(args, '--args');
    if (argsStr) def.args = argsStr.split(',').map((s) => s.trim()).filter(Boolean);
  }
  const envStr = flagVal(args, '--env');
  if (envStr) {
    def.env = {};
    for (const pair of envStr.split(',')) {
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      def.env[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim();
    }
  }
  const desc = flagVal(args, '--description');
  if (desc) def.description = desc;
  cfg.mcp[name] = def;
  saveConfig(cfg);
  log(`已注册 MCP 定义 ${name}（type=${type}）`);
}

function cmdMcpList(): void {
  const cfg = loadConfig();
  const defs = Object.values(cfg.mcp ?? {});
  if (defs.length === 0) {
    log('（MCP 定义库为空。用 skills mcp add <name> 注册。）');
    return;
  }
  for (const d of defs) {
    const detail = d.type === 'remote'
      ? d.url ?? ''
      : `${d.command ?? ''} ${(d.args ?? []).join(' ')}`.trim();
    log(`${d.name}  [${d.type}]  ${detail}`);
  }
}

function cmdMcpRemove(name: string | undefined): void {
  if (!name) {
    err('用法: skills mcp remove <name>');
    return;
  }
  const cfg = loadConfig();
  if (!cfg.mcp?.[name]) {
    err(`MCP 定义 ${name} 不存在。`);
    return;
  }
  delete cfg.mcp[name];
  saveConfig(cfg);
  log(`已删除 MCP 定义 ${name}（引用它的 harness 需同步调整）`);
}

function cmdMcp(sub: string | undefined, args: string[]): void {
  switch (sub) {
    case 'add':
      cmdMcpAdd(args[0], args.slice(1));
      break;
    case 'list':
      cmdMcpList();
      break;
    case 'remove':
      cmdMcpRemove(args[0]);
      break;
    default:
      log('mcp 子命令:');
      log('  add <name> --type stdio --command npx [--args a,b] [--env K=V]');
      log('  add <name> --type remote --url <url>');
      log('  list                   列出 MCP 定义库');
      log('  remove <name>          删除 MCP 定义');
  }
}

function main(): void {
  const rawArgs = process.argv.slice(2);
  // 剥离全局 --agent 标志及其值，避免其 value 被误判为 command/name。
  const args: string[] = [];
  for (let i = 0; i < rawArgs.length; i++) {
    if (rawArgs[i] === '--agent') { i++; continue; }
    if (rawArgs[i].startsWith('--agent=')) continue;
    args.push(rawArgs[i]);
  }
  const command = args[0] ?? '';
  const flags = args.slice(1);
  const name = firstPositional(flags);

  switch (command) {
    case 'init':
      cmdInit(flags.includes('--apply'), flags.includes('--project'));
      break;
    case 'use':
      cmdUse(name);
      break;
    case 'sync':
      runSync({
        prune: flags.includes('--prune'),
        dryRun: flags.includes('--dry-run'),
        globalOnly: flags.includes('--global'),
        projectOnly: flags.includes('--project'),
        restore: flags.includes('--restore') ? flags[flags.indexOf('--restore') + 1] : undefined,
      });
      break;
    case 'add':
      cmdAdd(name, flags);
      break;
    case 'remove':
      cmdRemove(name, flags);
      break;
    case 'list':
      cmdList();
      break;
    case 'why':
      cmdWhy(name);
      break;
    case 'doctor':
      cmdDoctor();
      break;
    case 'store':
      if (flags[0] === 'prune') cmdStorePrune(flags.includes('--dry-run'));
      else err('用法: skills store prune [--dry-run]');
      break;
    case 'harness':
      cmdHarness(flags[0], flags.slice(1));
      break;
    case 'mcp':
      cmdMcp(flags[0], flags.slice(1));
      break;
    default:
      log('技能注册表 CLI (pnpm 范式 · 全局/项目/场景三维管理 + harness 环境预设)');
      log(`全局选项: --agent <name>  指定目标 agent（默认 workbuddy）`);
      log(`已内置 agent: ${allProfiles().map((x) => x.name).join(', ')}`);
      log(`自定义 agent: 在 ~/.config/skills/agents.toml 注册（见 docs/RFC-multi-agent-extension.md）`);
      log('命令:');
      log('  init [--project]       预览/吸入技能到全局 registry');
      log('  use <scene>            统一切换 active_scene 并 sync');
      log('  sync [--global|--project] [--prune] [--dry-run]');
      log('  add <name> [--project] [--scene <scene>]');
      log('  remove <name> [--project] [--scene <scene>]');
      log('  list                   显示 global/project/effective 三组');
      log('  why <name>             解释技能来源与依赖');
      log('  doctor                 扫描未声明的 depends_on');
      log('  store prune [--dry-run] 预览当前配置未引用版本');
      log('  harness ...            环境预设切换（harness list 查看子命令）');
      log('  mcp ...                MCP 定义库管理（mcp list 查看子命令）');
  }
}

main();

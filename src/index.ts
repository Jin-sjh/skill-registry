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
import { writeLock } from './lock.js';
import { hashSkillDir } from './crypto.js';
import { doctor } from './doctor.js';
import type { ResolvedSkill } from './types.js';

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
    default:
      log('技能注册表 CLI (pnpm 范式 · 全局/项目/场景三维管理)');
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
  }
}

main();

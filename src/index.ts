#!/usr/bin/env node
import { AGENT_PROFILE } from './agent.js';
import { findProjectRoot } from './config.js';
// 迁移期：默认上下文来自兼容层（按 agent.ts 解析出的 Agent 构造；C4 切换到 SDK client 后不再引用）
import { defaultContext } from './legacy/compat.js';
import { allProfiles } from './profiles.js';
import type { AgentContext } from './sdk/context.js';
import { syncScene } from './service/sync.js';
import type { SyncOptions, SyncResult } from './service/sync.js';
import { addGlobal, addProject, removeGlobal, removeProject, useScene } from './service/subscriptions.js';
import { atRoot, readConfig } from './service/context.js';
import { restoreHarness, useHarness } from './service/harness.js';
import {
  addHarness,
  addHarnessMcp,
  listHarnesses,
  removeHarness,
  removeHarnessMcp,
  setHarnessModel,
  setHarnessScene,
} from './service/harness-admin.js';
import { addDefinition, hasDefinition, listDefinitions, removeDefinition } from './service/mcp.js';
import { effectiveSkills, findOrphans, initRegistry, runDoctor, whySkill } from './service/registry.js';
import type { HarnessStep } from './service/harness.js';
import type { ProjectResult } from './harness.js';
import type { MCPDefinition } from './types.js';

function log(...args: unknown[]): void {
  console.log(...args);
}

function err(...args: unknown[]): void {
  console.error(...args);
}

// 当前 Agent 的上下文；项目根由入口显式给出（服务层不读 cwd）。
function ctxAt(root?: string): AgentContext {
  return atRoot(defaultContext(), root);
}

function firstPositional(flags: string[]): string | undefined {
  return flags.find((flag) => !flag.startsWith('--'));
}

// 视图同步：业务逻辑在 service/sync.ts，这里只负责输出。
function runSync(opts: SyncOptions): void {
  renderSync(syncScene(ctxAt(findProjectRoot()), opts));
}

function renderSync(result: SyncResult): void {
  if (result.restore) {
    // I-001：这里保留 forEach(log) 的原始形态（会多输出下标与数组），见 .viberigor/issues.md
    result.restore.lines.forEach(log);
    return;
  }
  if (result.missingProjectConfig) {
    err('当前目录未找到 .skills.toml，无法同步项目视图。');
    return;
  }
  result.warnings.forEach((warning) => log('⚠️', warning));
  if (result.blocked) {
    result.errors.forEach((error) => err('❌', error));
    err('存在错误，未物化任何视图。');
    return;
  }
  for (const entry of result.logs) {
    if (Array.isArray(entry)) log(entry[0], entry[1]);
    else log(entry);
  }
  if (result.summary && !result.summary.dryRun) {
    const s = result.summary;
    log(
      `✓ 已同步场景 ${s.scene}` +
        (s.globalCount !== undefined ? `：全局 ${s.globalCount} 个` : '') +
        (s.projectCount !== undefined ? `，项目 ${s.projectCount} 个` : ''),
    );
  }
}

function cmdInit(apply: boolean, projectOnly: boolean): void {
  const root = projectOnly ? findProjectRoot() : undefined;
  const result = initRegistry(ctxAt(root), { apply, projectOnly });
  if (result.status === 'no-project-root') {
    err('当前目录未识别到项目根目录。');
    return;
  }
  const { source, plans, registry: reg } = result;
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
  const applied = result.applied!;
  if (applied.createdConfig) log('已创建配置', applied.createdConfig);
  // I-001：这里保留 forEach(log) 的原始形态（会多输出下标与数组），见 .viberigor/issues.md
  applied.migrated.forEach(log);
  applied.legacy.forEach(log);
  if (applied.createdProjectConfig) log('已创建项目 .skills.toml');
  log(`✓ 已吸入注册表 ${reg}`);
}

function cmdUse(scene: string | undefined): void {
  if (!scene) {
    err('用法: skills use <scene>');
    return;
  }
  const result = useScene(ctxAt(findProjectRoot()), scene, { afterSave: () => log('已切换到统一场景', scene) });
  renderSync(result);
}

function cmdAdd(name: string | undefined, flags: string[]): void {
  if (!name) {
    err('用法: skills add <name> [--project] [--scene <scene>]');
    return;
  }
  const project = flags.includes('--project');
  const sceneFlag = flags.indexOf('--scene');
  const scene = sceneFlag >= 0 ? flags[sceneFlag + 1] : readConfig(defaultContext()).active_scene;
  const root = project ? findProjectRoot() : undefined;
  if (project && !root) {
    err('当前目录未识别到项目根目录。');
    return;
  }

  if (project && root) {
    addProject(root, name, scene);
    log('已添加 ' + name + ' 到项目场景 ' + scene);
    runSync({ prune: false, dryRun: false, projectOnly: true });
    return;
  }

  addGlobal(defaultContext(), name, scene);
  log('已添加 ' + name + ' 到全局场景 ' + scene);
  runSync({ prune: false, dryRun: false, globalOnly: true });
}

function cmdRemove(name: string | undefined, flags: string[]): void {
  if (!name) {
    err('用法: skills remove <name> [--project] [--scene <scene>]');
    return;
  }
  const project = flags.includes('--project');
  const sceneFlag = flags.indexOf('--scene');
  const scene = sceneFlag >= 0 ? flags[sceneFlag + 1] : readConfig(defaultContext()).active_scene;
  const root = project ? findProjectRoot() : undefined;
  if (project && !root) {
    err('当前目录未识别到项目根目录。');
    return;
  }

  if (project && root) {
    removeProject(root, name, scene);
    log('已从项目场景 ' + scene + ' 移除 ' + name);
    runSync({ prune: false, dryRun: false, projectOnly: true });
    return;
  }

  removeGlobal(defaultContext(), name, scene);
  log('已从全局场景 ' + scene + ' 移除 ' + name);
  runSync({ prune: false, dryRun: false, globalOnly: true });
}

function cmdList(): void {
  // 命令行 list 不记录来源配置（与现状一致）
  const { agent, activeScene, mode, context } = effectiveSkills(ctxAt(findProjectRoot()), { withSource: false });
  log(`agent: ${agent}  场景: ${activeScene}  模式: ${mode}`);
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
  // 命令行 why 不记录来源配置，因此“来源配置”显示 (未知)：现有行为，保持不变
  const hits = whySkill(ctxAt(findProjectRoot()), name, { withSource: false });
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
  const findings = runDoctor(defaultContext());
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
  const orphans = findOrphans(ctxAt(findProjectRoot()));
  if (!orphans.length) {
    log('✓ 当前配置可见范围内无孤立版本。');
    return;
  }
  log(`发现 ${orphans.length} 个未被当前全局/项目配置引用的版本：`);
  for (const orphan of orphans) {
    if (dryRun) log(`[dry-run] 将移除 ${orphan.path}`);
    else log(`待移除（安全起见请使用明确清理流程） ${orphan.path}`);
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

function renderHarnessStep(step: HarnessStep): void {
  switch (step.kind) {
    case 'scene':
      if (step.dryRun) {
        log(`[dry-run] 将切换到场景 ${step.scene}（harness ${step.harness}）`);
      } else if (step.sceneMissing) {
        log(`⚠️  harness ${step.harness} 引用的场景 ${step.scene} 不存在，技能视图保持现状`);
      } else {
        log(`已切换到统一场景 ${step.scene}（harness ${step.harness}）`);
      }
      return;
    case 'sync':
      renderSync(step.result);
      return;
    case 'mcp-skipped':
      log(`⚠️  agent ${step.agent} 未配置 MCP 投影路径，跳过 MCP 投影`);
      return;
    case 'mcp':
    case 'model':
      outputResult(step.result);
      return;
  }
}

function cmdHarnessUse(name: string | undefined, args: string[]): void {
  if (!name) {
    err('用法: skills harness use <name> [--dry-run]');
    return;
  }
  const dryRun = args.includes('--dry-run');
  const result = useHarness(ctxAt(findProjectRoot()), name, { dryRun, onStep: renderHarnessStep });
  if (result.status === 'missing') {
    err(`harness ${name} 不存在。可用 skills harness list 查看，skills harness add <name> 创建。`);
    return;
  }

  // 生效提示
  if (!dryRun) {
    if (AGENT_PROFILE.name === 'codebuddy' || AGENT_PROFILE.name === 'workbuddy') {
      log('提示：CodeBuddy models.json 变更约 1 秒后热重载；.mcp.json 变更后建议重启会话确认生效。');
    } else if (AGENT_PROFILE.name === 'claude-code') {
      log('提示：Claude Code settings.json 变更后需重启会话或运行 /doctor 确认。');
    }
  }
}

function cmdHarnessList(): void {
  const { active, harnesses } = listHarnesses(defaultContext());
  log(`active_harness: ${active ?? '(未设置)'}`);
  if (harnesses.length === 0) {
    log('（暂无 harness。用 skills harness add <name> [--scene <s>] 创建。）');
    return;
  }
  for (const h of harnesses) {
    const mark = active === h.name ? '*' : ' ';
    const mcp = h.mcp.length ? h.mcp.join(', ') : '-';
    log(`${mark} ${h.name}: scene=${h.scene}  mcp=[${mcp}]  model=${h.model ?? '-'}`);
  }
}

function cmdHarnessAdd(name: string | undefined, args: string[]): void {
  if (!name) {
    err('用法: skills harness add <name> [--scene <s>]');
    return;
  }
  const result = addHarness(defaultContext(), name, flagVal(args, '--scene'));
  if (result.status === 'duplicate') {
    err(`harness ${name} 已存在。`);
    return;
  }
  log(`已创建 harness ${name}（scene=${result.scene}，MCP/模型待配置）`);
}

function cmdHarnessRemove(name: string | undefined): void {
  if (!name) {
    err('用法: skills harness remove <name>');
    return;
  }
  if (removeHarness(defaultContext(), name).status === 'missing') {
    err(`harness ${name} 不存在。`);
    return;
  }
  log(`已删除 harness ${name}（MCP 定义库与 scene 不受影响）`);
}

function cmdHarnessSetModel(name: string | undefined, args: string[]): void {
  if (!name || !args[0]) {
    err('用法: skills harness set-model <name> <model>');
    return;
  }
  if (setHarnessModel(defaultContext(), name, args[0]).status === 'missing') {
    err(`harness ${name} 不存在。`);
    return;
  }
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
  if (setHarnessScene(defaultContext(), name, scene).status === 'missing') {
    err(`harness ${name} 不存在。`);
    return;
  }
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
  const result = addHarnessMcp(defaultContext(), name, mcpName);
  if (result.status !== 'ok') {
    err(`harness ${name} 不存在。`);
    return;
  }
  if (result.unregistered) log(`⚠️  MCP 定义 ${mcpName} 未注册，请先 skills mcp add ${mcpName}`);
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
  if (removeHarnessMcp(defaultContext(), name, mcpName).status === 'missing') {
    err(`harness ${name} 不存在。`);
    return;
  }
  log(`harness ${name} 已移除 MCP server ${mcpName}（下次 harness use 生效）`);
}

function cmdHarnessRestore(name: string | undefined): void {
  if (!name) {
    err('用法: skills harness restore <name>');
    return;
  }
  const result = restoreHarness(defaultContext(), name);
  if (result.status === 'lock-error') {
    err('❌', result.message);
    return;
  }
  if (result.status === 'not-found') {
    err(`未找到 harness ${name} 的投影记录。`);
    return;
  }
  // I-001：这里保留 forEach(log) 的原始形态（会多输出下标与数组），见 .viberigor/issues.md
  for (const lines of result.restoredFiles) lines.forEach(log);
  if (!result.restored) {
    if (result.projectionFiles.length > 0) {
      log(`harness ${name} 的投影无备份记录（投影时目标文件原本不存在，未产生备份）。`);
      log(`如需清理，请手动处理: ${result.projectionFiles.join(', ')}`);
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
  // 先查重名，再校验参数（与原实现的错误优先级一致）
  if (hasDefinition(defaultContext(), name)) {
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
  const result = addDefinition(defaultContext(), def);
  if (result.status === 'duplicate') {
    err(`MCP 定义 ${name} 已存在。`);
    return;
  }
  log(`已注册 MCP 定义 ${name}（type=${type}）`);
}

function cmdMcpList(): void {
  const defs = listDefinitions(defaultContext());
  if (defs.length === 0) {
    log('（MCP 定义库为空。用 skills mcp add <name> 注册。）');
    return;
  }
  for (const d of defs) log(`${d.name}  [${d.type}]  ${d.detail}`);
}

function cmdMcpRemove(name: string | undefined): void {
  if (!name) {
    err('用法: skills mcp remove <name>');
    return;
  }
  if (removeDefinition(defaultContext(), name).status === 'missing') {
    err(`MCP 定义 ${name} 不存在。`);
    return;
  }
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

// UI 后端 API 层：复用底层纯函数，向渲染进程暴露 JSON 接口。
// 不直接 import index.ts（其 main() 会在加载时执行），所有命令逻辑在此基于
// config / registry / resolver / materialize / lock / harness / profiles 重新组合。

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { AGENT_NAME, AGENT_PROFILE } from '../agent.js';
import {
  CONFIG_PATH,
  VIEW_DIR,
  findProjectRoot,
  loadConfig,
  loadProjectConfig,
  projectConfigPath,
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
import { allProfiles, builtinAgentNames } from '../profiles.js';
import { resolveContext } from '../resolver.js';
import {
  explicitAgent,
  getChoiceFile,
  getStartupResolution,
  listAgents,
  orderedProfiles,
  writeChoice,
} from '../service/agents.js';
import type { AgentSource } from '../service/agents.js';
import { syncScene } from '../service/sync.js';
import type { SyncResult } from '../service/sync.js';
import { restoreHarness, useHarness } from '../service/harness.js';
import { addDefinition, removeDefinition } from '../service/mcp.js';
import type { HarnessStep } from '../service/harness.js';
import { computeContext, hasProjectConfig } from '../service/context.js';
import { addGlobal, addProject, removeGlobal, removeProject, setActiveScene } from '../service/subscriptions.js';
import { doctor } from '../doctor.js';
import type { MCPDefinition } from '../types.js';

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

interface SyncOutput {
  logs: string[];
  warnings: string[];
  errors: string[];
  summary: string;
}

// 视图同步：业务逻辑在 service/sync.ts，这里只把结果映射为 IPC 返回结构。
function runSyncApi(
  opts: { prune: boolean; dryRun: boolean; globalOnly?: boolean; projectOnly?: boolean; restore?: string },
  root?: string,
): SyncOutput {
  return syncOutputApi(syncScene(opts, { root }));
}

function syncOutputApi(r: SyncResult): SyncOutput {
  const out: SyncOutput = { logs: [], warnings: r.warnings, errors: [], summary: '' };
  if (r.restore) {
    out.logs = [...r.restore.lines];
    out.summary = `已从 ${r.restore.from} 恢复视图`;
    return out;
  }
  if (r.missingProjectConfig) {
    out.errors.push('当前目录未找到 .skills.toml，无法同步项目视图。');
    return out;
  }
  if (r.blocked) {
    out.errors.push(...r.errors, '存在错误，未物化任何视图。');
    return out;
  }
  out.logs = r.logs.map((entry) => (Array.isArray(entry) ? `${entry[0]} ${entry[1]}` : entry));
  const sm = r.summary!;
  out.summary =
    `已同步场景 ${sm.scene}` +
    (sm.globalCount !== undefined ? `：全局 ${sm.globalCount} 个` : '') +
    (sm.projectCount !== undefined ? `，项目 ${sm.projectCount} 个` : '') +
    (sm.dryRun ? '（dry-run）' : '');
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
    addProject(r, name, scene);
    return { logs: ['已添加 ' + name + ' 到项目场景 ' + scene], sync: runSyncApi({ prune: false, dryRun: false, projectOnly: true }, r) };
  }
  addGlobal(name, scene);
  return { logs: ['已添加 ' + name + ' 到全局场景 ' + scene], sync: runSyncApi({ prune: false, dryRun: false, globalOnly: true }) };
}

function removeSkillApi(name: string, project: boolean, scene: string, root?: string) {
  if (project) {
    const r = resolveRoot(root);
    if (!r) return { error: '当前目录未识别到项目根目录。' };
    removeProject(r, name, scene, { alwaysSave: true });
    return { logs: ['已从项目场景 ' + scene + ' 移除 ' + name], sync: runSyncApi({ prune: false, dryRun: false, projectOnly: true }, r) };
  }
  removeGlobal(name, scene, { alwaysSave: true });
  return { logs: ['已从全局场景 ' + scene + ' 移除 ' + name], sync: runSyncApi({ prune: false, dryRun: false, globalOnly: true }) };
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

type ApiHarnessStep = { label: string; actions?: string[]; warnings?: string[]; errors?: string[]; logs?: string[] };

function toHarnessApiStep(step: HarnessStep, name: string): ApiHarnessStep {
  switch (step.kind) {
    case 'scene':
      return {
        label: '切换场景',
        actions: [step.dryRun ? `[dry-run] 将切换到场景 ${step.scene}` : `已切换到场景 ${step.scene}（harness ${name}）`],
      };
    case 'sync': {
      const out = syncOutputApi(step.result);
      return { label: '技能视图同步', logs: out.logs, warnings: out.warnings, errors: out.errors };
    }
    case 'mcp-skipped':
      return { label: 'MCP 投影', warnings: [`agent ${step.agent} 未配置 MCP 投影路径，跳过`], actions: [] };
    case 'mcp':
      return { label: 'MCP 投影', ...step.result };
    case 'model':
      return { label: '模型投影', ...step.result };
  }
}

function harnessUseApi(name: string, dryRun: boolean, root?: string) {
  const steps: ApiHarnessStep[] = [];
  const result = useHarness(name, { root }, {
    dryRun,
    onStep: (step) => steps.push(toHarnessApiStep(step, name)),
  });
  if (result.status === 'missing') return { error: `harness ${name} 不存在。` };
  return { steps };
}

function mcpAddApi(def: any) {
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
  const result = addDefinition(out);
  if (result.status === 'duplicate') return { error: `MCP 定义 ${def.name} 已存在。` };
  return { ok: true, def: result.def };
}

// 启动来源：main.ts 设置的解析结果优先；未设置时（测试等）按显式参数推断。
function currentSource(): AgentSource {
  const res = getStartupResolution();
  if (res) return res.source;
  return explicitAgent(process.argv, process.env) ? 'explicit' : 'default';
}

function getAgentsInfo() {
  const profiles = allProfiles();
  return {
    current: AGENT_NAME,
    profiles: profiles.map((p) => p.name),
    source: currentSource(),
    agents: listAgents(orderedProfiles(profiles, builtinAgentNames()), AGENT_PROFILE.name),
  };
}

// 校验顺序：规范名 -> 显式来源拒绝 -> 等于当前不写 -> 写入并要求重启。
function setAgentApi(name: unknown): ApiResult {
  if (typeof name !== 'string' || !allProfiles().some((p) => p.name === name)) {
    return { ok: false, error: `未知的 Agent: ${String(name)}` };
  }
  if (currentSource() === 'explicit') {
    return { ok: false, error: '当前 Agent 由命令行参数或环境变量指定，需要去掉该指定后才能在界面中切换。' };
  }
  if (name === AGENT_PROFILE.name) return { ok: true, data: { restart: false } };
  const file = getChoiceFile();
  if (!file) return { ok: false, error: '未设置记住选择的文件路径。' };
  writeChoice(file, name);
  return { ok: true, data: { restart: true } };
}

export function dispatch(method: string, params: Record<string, any> = {}): ApiResult {
  try {
    const root = params.projectRoot as string | undefined;
    switch (method) {
      case 'getState':
        return { ok: true, data: getState(root) };
      case 'getAgents':
        return { ok: true, data: getAgentsInfo() };
      case 'setAgent':
        return setAgentApi(params.name);
      case 'setScene':
        return { ok: true, data: { activeScene: setActiveScene(params.scene) } };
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
        const r = restoreHarness(params.name);
        if (r.status === 'lock-error') return { ok: false, error: r.message };
        if (r.status === 'not-found') return { ok: false, error: `未找到 harness ${params.name} 的投影记录。` };
        const logs = r.restoredFiles.flat();
        if (!r.restored) logs.push(`harness ${params.name} 没有可恢复的投影备份。`);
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
        if (removeDefinition(params.name).status === 'missing') return { ok: false, error: `MCP 定义 ${params.name} 不存在。` };
        return { ok: true };
      }
      default:
        return { ok: false, error: `未知方法: ${method}` };
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

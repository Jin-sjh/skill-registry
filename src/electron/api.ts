// UI 后端 API 层：复用底层纯函数，向渲染进程暴露 JSON 接口。
// 不直接 import index.ts（其 main() 会在加载时执行），所有命令逻辑在此基于
// config / registry / resolver / materialize / lock / harness / profiles 重新组合。

import { existsSync } from 'node:fs';
import { AGENT_NAME, AGENT_PROFILE } from '../agent.js';
import { findProjectRoot } from '../config.js';
// 迁移期：默认上下文来自兼容层（按 agent.ts 解析出的 Agent 构造；C4 切换到 SDK client 后不再引用）
import { defaultContext } from '../legacy/compat.js';
import { allProfiles, builtinAgentNames } from '../profiles.js';
import type { AgentContext } from '../sdk/context.js';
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
import {
  addHarness,
  addHarnessMcp,
  listHarnesses,
  removeHarness,
  removeHarnessMcp,
  setHarnessModel,
  setHarnessScene,
} from '../service/harness-admin.js';
import { addDefinition, listDefinitions, removeDefinition } from '../service/mcp.js';
import type { HarnessStep } from '../service/harness.js';
import { atRoot } from '../service/context.js';
import { findOrphans, initRegistry, runDoctor, skillOverview, whySkill } from '../service/registry.js';
import { setSettings, stateOverview } from '../service/settings.js';
import {
  addGlobal,
  addProject,
  addScene,
  removeGlobal,
  removeProject,
  removeScene,
  setActiveScene,
} from '../service/subscriptions.js';
import type { MCPDefinition } from '../types.js';

export interface ApiResult {
  ok: boolean;
  data?: unknown;
  error?: string;
}

// ---- 胶水工具（复刻 index.ts 的 cmd 逻辑，但不碰 console） ----

// 当前 Agent 的上下文；项目根按每次调用的参数给出（服务层不读 cwd）。
function ctxAt(root?: string): AgentContext {
  return atRoot(defaultContext(), root);
}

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
  return syncOutputApi(syncScene(ctxAt(root), opts));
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
  return stateOverview(ctxAt(resolveRoot(root)));
}

function listSkillsApi(root?: string) {
  return skillOverview(ctxAt(root));
}

function addSkillApi(name: string, project: boolean, scene: string, root?: string) {
  if (project) {
    const r = resolveRoot(root);
    if (!r) return { error: '当前目录未识别到项目根目录。' };
    addProject(r, name, scene);
    return { logs: ['已添加 ' + name + ' 到项目场景 ' + scene], sync: runSyncApi({ prune: false, dryRun: false, projectOnly: true }, r) };
  }
  addGlobal(defaultContext(), name, scene);
  return { logs: ['已添加 ' + name + ' 到全局场景 ' + scene], sync: runSyncApi({ prune: false, dryRun: false, globalOnly: true }) };
}

function removeSkillApi(name: string, project: boolean, scene: string, root?: string) {
  if (project) {
    const r = resolveRoot(root);
    if (!r) return { error: '当前目录未识别到项目根目录。' };
    removeProject(r, name, scene, { alwaysSave: true });
    return { logs: ['已从项目场景 ' + scene + ' 移除 ' + name], sync: runSyncApi({ prune: false, dryRun: false, projectOnly: true }, r) };
  }
  removeGlobal(defaultContext(), name, scene, { alwaysSave: true });
  return { logs: ['已从全局场景 ' + scene + ' 移除 ' + name], sync: runSyncApi({ prune: false, dryRun: false, globalOnly: true }) };
}

function whyApi(name: string, root?: string) {
  return { hits: whySkill(ctxAt(root), name) };
}

function initApi(apply: boolean, projectOnly: boolean, root?: string) {
  const r = projectOnly ? resolveRoot(root) : undefined;
  const result = initRegistry(ctxAt(r), { apply, projectOnly });
  if (result.status === 'no-project-root') return { error: '当前目录未识别到项目根目录。' };
  const { source, plans, registry: reg } = result;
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
  const applied = result.applied!;
  if (applied.createdConfig) logs.push(`已创建配置 ${applied.createdConfig}`);
  logs.push(...applied.migrated, ...applied.legacy);
  if (applied.createdProjectConfig) logs.push('已创建项目 .skills.toml');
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
  const result = useHarness(ctxAt(root), name, {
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
  const result = addDefinition(defaultContext(), out);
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
        return { ok: true, data: { activeScene: setActiveScene(defaultContext(), params.scene) } };
      case 'addScene':
        if (addScene(defaultContext(), params.name).status === 'duplicate') {
          return { ok: false, error: `场景 ${params.name} 已存在。` };
        }
        return { ok: true };
      case 'removeScene':
        removeScene(defaultContext(), params.name);
        return { ok: true };
      case 'setMode':
        setSettings(defaultContext(), { mode: params.mode === 'strict' ? 'strict' : 'lenient' });
        return { ok: true };
      case 'setLink':
        setSettings(defaultContext(), { link: params.link === 'copy' ? 'copy' : 'symlink' });
        return { ok: true };
      case 'setShareRegistry':
        setSettings(defaultContext(), { shareRegistry: Boolean(params.value) });
        return { ok: true };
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
        return { ok: true, data: { findings: runDoctor(defaultContext()) } };
      case 'storePrune':
        return {
          ok: true,
          data: { orphans: findOrphans(ctxAt(resolveRoot(root))), dryRun: Boolean(params.dryRun) },
        };
      case 'harnessList':
        return { ok: true, data: listHarnesses(defaultContext()) };
      case 'harnessUse': {
        const r = harnessUseApi(params.name, Boolean(params.dryRun), root) as any;
        if (r.error) return { ok: false, error: r.error };
        return { ok: true, data: r };
      }
      case 'harnessAdd':
        if (addHarness(defaultContext(), params.name, params.scene ?? undefined).status === 'duplicate') {
          return { ok: false, error: `harness ${params.name} 已存在。` };
        }
        return { ok: true };
      case 'harnessRemove':
        if (removeHarness(defaultContext(), params.name).status === 'missing') {
          return { ok: false, error: `harness ${params.name} 不存在。` };
        }
        return { ok: true };
      case 'harnessSetModel':
        if (setHarnessModel(defaultContext(), params.name, params.model).status === 'missing') {
          return { ok: false, error: `harness ${params.name} 不存在。` };
        }
        return { ok: true };
      case 'harnessSetScene':
        if (setHarnessScene(defaultContext(), params.name, params.scene).status === 'missing') {
          return { ok: false, error: `harness ${params.name} 不存在。` };
        }
        return { ok: true };
      case 'harnessAddMcp': {
        // 桌面端：MCP 未注册时拒绝且不写配置（命令行则提示后照样加入）
        const r = addHarnessMcp(defaultContext(), params.name, params.mcpName, { requireDefined: true });
        if (r.status === 'missing') return { ok: false, error: `harness ${params.name} 不存在。` };
        if (r.status === 'undefined-mcp') return { ok: false, error: `MCP 定义 ${params.mcpName} 未注册，请先 mcp add。` };
        return { ok: true };
      }
      case 'harnessRemoveMcp':
        if (removeHarnessMcp(defaultContext(), params.name, params.mcpName).status === 'missing') {
          return { ok: false, error: `harness ${params.name} 不存在。` };
        }
        return { ok: true };
      case 'harnessRestore': {
        const r = restoreHarness(defaultContext(), params.name);
        if (r.status === 'lock-error') return { ok: false, error: r.message };
        if (r.status === 'not-found') return { ok: false, error: `未找到 harness ${params.name} 的投影记录。` };
        const logs = r.restoredFiles.flat();
        if (!r.restored) logs.push(`harness ${params.name} 没有可恢复的投影备份。`);
        return { ok: true, data: { logs } };
      }
      case 'mcpList':
        return {
          ok: true,
          data: listDefinitions(defaultContext()).map((d) => ({ name: d.name, type: d.type, detail: d.detail })),
        };
      case 'mcpAdd':
        return { ok: true, data: mcpAddApi(params) };
      case 'mcpRemove': {
        if (removeDefinition(defaultContext(), params.name).status === 'missing') return { ok: false, error: `MCP 定义 ${params.name} 不存在。` };
        return { ok: true };
      }
      default:
        return { ok: false, error: `未知方法: ${method}` };
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

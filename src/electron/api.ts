// UI 后端 API 层：把渲染进程的 IPC 调用映射到 SDK client，返回 { ok, data } 结构。
// 业务能力只来自 ../sdk/index.js；Agent 的取值与桌面端启动状态来自叶子模块 ../agents/resolve.js。
// IPC 方法名与返回结构保持不变（见 api-characterization / api-harness-characterization / api-agents）。

import { existsSync } from 'node:fs';
import {
  DEFAULT_AGENT,
  builtinOrder,
  explicitAgent,
  getChoiceFile,
  getStartupResolution,
  knownProfiles,
  listAgents,
  orderedProfiles,
  writeChoice,
} from '../agents/resolve.js';
import type { AgentProfile, AgentSource } from '../agents/resolve.js';
import { createClient, findProjectRoot } from '../sdk/index.js';
import type { Client, ClientHarnessStep, SyncRunResult } from '../sdk/index.js';
import type { MCPDefinition } from '../types.js';

export interface ApiResult {
  ok: boolean;
  data?: unknown;
  error?: string;
}

// ---- 当前 Agent ----

// 请求的名字（可能是别名或大小写不同的写法，原样显示）：main.ts 设置的启动结果优先；
// 未设置时（只有测试会这样）按显式规则：--agent 参数 > SKILLS_AGENT > workbuddy。
function currentAgentName(): string {
  return getStartupResolution()?.name ?? explicitAgent(process.argv, process.env) ?? process.env.SKILLS_AGENT ?? DEFAULT_AGENT;
}

// 首次使用时构造并缓存（与改造前一样，进程内只解析一次 Agent 与 agents.toml）。
let baseClient: Client | undefined;
function client(root?: string): Client {
  baseClient ??= createClient({ agent: currentAgentName() });
  return baseClient.withProjectRoot(root);
}

let profilesCache: AgentProfile[] | undefined;
function profiles(): AgentProfile[] {
  profilesCache ??= knownProfiles();
  return profilesCache;
}

// ---- 胶水工具 ----

function resolveRoot(p?: string): string | undefined {
  if (p && existsSync(p)) return p;
  return findProjectRoot(process.cwd());
}

interface SyncOutput {
  logs: string[];
  warnings: string[];
  errors: string[];
  summary: string;
}

function syncOutputApi(r: SyncRunResult): SyncOutput {
  const out: SyncOutput = { logs: [], warnings: r.warnings, errors: [], summary: '' };
  if (r.restore) {
    out.logs = r.actions.map((a) => a.message);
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
  out.logs = r.actions.map((a) => a.message);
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
  return { ...client(resolveRoot(root)).settings.overview(), agent: currentAgentName() };
}

function subscriptionApi(action: 'add' | 'remove', name: string, project: boolean, scene: string, root?: string) {
  // 全局订阅的同步不带项目根（改造前就是如此）；项目订阅用解析出的项目根
  const r = project ? resolveRoot(root) : undefined;
  if (project && !r) return { error: '当前目录未识别到项目根目录。' };
  const c = client(r);
  const result =
    action === 'add' ? c.scene.add(name, { project, scene }) : c.scene.remove(name, { project, scene, alwaysSave: true });
  if (result.status === 'no-project-root') return { error: '当前目录未识别到项目根目录。' };
  const where = project ? '项目' : '全局';
  const log = action === 'add' ? '已添加 ' + name + ' 到' + where + '场景 ' + scene : '已从' + where + '场景 ' + scene + ' 移除 ' + name;
  return { logs: [log], sync: syncOutputApi(result.sync) };
}

function initApi(apply: boolean, projectOnly: boolean, root?: string) {
  const r = projectOnly ? resolveRoot(root) : undefined;
  const result = client(r).registry.import({ apply, projectOnly });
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

function toHarnessApiStep(step: ClientHarnessStep, name: string): ApiHarnessStep {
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
    case 'model':
      return {
        label: step.kind === 'mcp' ? 'MCP 投影' : '模型投影',
        ...step.result,
        actions: step.result.actions.map((a) => a.message),
      };
    case 'projection':
      return {
        label: 'MCP 与模型投影',
        actions: step.results.flatMap((r) => r.actions.map((a) => a.message)),
        warnings: [...step.results.flatMap((r) => r.warnings), ...step.warnings],
        errors: step.results.flatMap((r) => r.errors),
      };
  }
}

function harnessUseApi(name: string, dryRun: boolean, root?: string) {
  const result = client(root).harness.use(name, { dryRun });
  if (result.status === 'missing') return { error: `harness ${name} 不存在。` };
  if (result.status === 'migration-required') return { error: '配置尚未迁移到场景模型（SKILLS_NO_MIGRATE=1），不能切换 harness。' };
  return { steps: result.steps.map((s) => toHarnessApiStep(s, name)) };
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
  const result = client().mcp.add(out);
  if (result.status === 'duplicate') return { error: `MCP 定义 ${def.name} 已存在。` };
  if (result.status === 'migration-required') return { error: '配置尚未迁移到场景模型（SKILLS_NO_MIGRATE=1），不能修改 MCP 定义库。' };
  return { ok: true, def: result.def };
}

// 启动来源：main.ts 设置的解析结果优先；未设置时（测试等）按显式参数推断。
function currentSource(): AgentSource {
  const res = getStartupResolution();
  if (res) return res.source;
  return explicitAgent(process.argv, process.env) ? 'explicit' : 'default';
}

function getAgentsInfo() {
  const all = profiles();
  return {
    current: currentAgentName(),
    profiles: all.map((p) => p.name),
    source: currentSource(),
    agents: listAgents(orderedProfiles(all, builtinOrder()), client().context.adapter.name),
  };
}

// 校验顺序：规范名 -> 显式来源拒绝 -> 等于当前不写 -> 写入并要求重启。
function setAgentApi(name: unknown): ApiResult {
  if (typeof name !== 'string' || !profiles().some((p) => p.name === name)) {
    return { ok: false, error: `未知的 Agent: ${String(name)}` };
  }
  if (currentSource() === 'explicit') {
    return { ok: false, error: '当前 Agent 由命令行参数或环境变量指定，需要去掉该指定后才能在界面中切换。' };
  }
  if (name === client().context.adapter.name) return { ok: true, data: { restart: false } };
  const file = getChoiceFile();
  if (!file) return { ok: false, error: '未设置记住选择的文件路径。' };
  writeChoice(file, name);
  return { ok: true, data: { restart: true } };
}

// 业务结果里“不存在”的统一报错
const missingHarness = (name: unknown): ApiResult => ({ ok: false, error: `harness ${name} 不存在。` });

// scene-model（任务 7.4）：IPC 名称与结构不变。写入调用需要时自动迁移（任务 7.8），但结果里不加迁移报告字段：
// api-characterization 对整个结果做相等断言、须不改即通过（验收 11），迁移提示留给 desktop-ui-v2。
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
        return { ok: true, data: { activeScene: client().scene.setActive(params.scene) } };
      case 'addScene':
        if (client().scene.create(params.name).status === 'duplicate') {
          return { ok: false, error: `场景 ${params.name} 已存在。` };
        }
        return { ok: true };
      case 'removeScene':
        client().scene.delete(params.name);
        return { ok: true };
      case 'setMode':
        client().settings.set({ mode: params.mode === 'strict' ? 'strict' : 'lenient' });
        return { ok: true };
      case 'setLink':
        client().settings.set({ link: params.link === 'copy' || params.link === 'auto' ? params.link : 'symlink' });
        return { ok: true };
      case 'setShareRegistry':
        client().settings.set({ shareRegistry: Boolean(params.value) });
        return { ok: true };
      case 'init':
        return { ok: true, data: initApi(Boolean(params.apply), Boolean(params.projectOnly), root) };
      case 'listSkills':
        return { ok: true, data: client(root).scene.overview() };
      case 'addSkill': {
        const r = subscriptionApi('add', params.name, Boolean(params.project), params.scene ?? 'general', root) as any;
        if (r.error) return { ok: false, error: r.error };
        return { ok: true, data: r };
      }
      case 'removeSkill':
        return { ok: true, data: subscriptionApi('remove', params.name, Boolean(params.project), params.scene ?? 'general', root) };
      case 'sync': {
        const c = client(root);
        const restore = params.restore as string | undefined;
        const result = restore
          ? c.sync.restore(restore, params.projectOnly ? 'project' : 'global')
          : c.sync.run({
              prune: Boolean(params.prune),
              dryRun: Boolean(params.dryRun),
              globalOnly: Boolean(params.globalOnly),
              projectOnly: Boolean(params.projectOnly),
            });
        return { ok: true, data: syncOutputApi(result) };
      }
      case 'why':
        return { ok: true, data: { hits: client(root).scene.why(params.name) } };
      case 'doctor':
        return { ok: true, data: { findings: client().doctor.run() } };
      case 'storePrune':
        return {
          ok: true,
          data: { orphans: client(resolveRoot(root)).registry.orphans(), dryRun: Boolean(params.dryRun) },
        };
      case 'harnessList':
        return { ok: true, data: client().harness.list() };
      case 'harnessUse': {
        const r = harnessUseApi(params.name, Boolean(params.dryRun), root) as any;
        if (r.error) return { ok: false, error: r.error };
        return { ok: true, data: r };
      }
      case 'harnessAdd':
        if (client().harness.add(params.name, { scene: params.scene ?? undefined }).status === 'duplicate') {
          return { ok: false, error: `harness ${params.name} 已存在。` };
        }
        return { ok: true };
      case 'harnessRemove':
        return client().harness.remove(params.name).status === 'missing' ? missingHarness(params.name) : { ok: true };
      case 'harnessSetModel':
        return client().harness.setModel(params.name, params.model).status === 'missing'
          ? missingHarness(params.name)
          : { ok: true };
      case 'harnessSetScene':
        return client().harness.setScene(params.name, params.scene).status === 'missing'
          ? missingHarness(params.name)
          : { ok: true };
      case 'harnessAddMcp': {
        // 桌面端：MCP 未注册时拒绝且不写配置（命令行则提示后照样加入）
        const r = client().harness.addMcp(params.name, params.mcpName, { requireDefined: true });
        if (r.status === 'missing') return missingHarness(params.name);
        if (r.status === 'undefined-mcp') return { ok: false, error: `MCP 定义 ${params.mcpName} 未注册，请先 mcp add。` };
        return { ok: true };
      }
      case 'harnessRemoveMcp':
        return client().harness.removeMcp(params.name, params.mcpName).status === 'missing'
          ? missingHarness(params.name)
          : { ok: true };
      case 'harnessRestore': {
        const r = client().harness.restore(params.name);
        if (r.status === 'lock-error') return { ok: false, error: r.message };
        if (r.status === 'not-found') return { ok: false, error: `未找到 harness ${params.name} 的投影记录。` };
        const logs = r.restoredFiles.flat();
        if (!r.restored) logs.push(`harness ${params.name} 没有可恢复的投影备份。`);
        return { ok: true, data: { logs } };
      }
      case 'mcpList':
        return { ok: true, data: client().mcp.list().map((d) => ({ name: d.name, type: d.type, detail: d.detail })) };
      case 'mcpAdd':
        return { ok: true, data: mcpAddApi(params) };
      case 'mcpRemove':
        if (client().mcp.remove(params.name).status === 'missing') return { ok: false, error: `MCP 定义 ${params.name} 不存在。` };
        return { ok: true };
      default:
        return { ok: false, error: `未知方法: ${method}` };
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

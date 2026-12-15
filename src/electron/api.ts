// 桌面端后端 API 层（desktop-ui-v2 design D1）：IPC 方法直接映射 SDK，返回 { ok, data | error }。
// 这里不拼装业务流程：取 SDK 对象、调用、把业务失败状态与 SdkError 转成 ok:false。业务能力只来自 ../sdk/index.js；
// Agent 的取值与桌面端启动状态来自叶子模块 ../agents/resolve.js。

import { existsSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import {
  DEFAULT_AGENT,
  builtinOrder,
  explicitAgent,
  getStartupResolution,
  knownProfiles,
  listAgents,
  orderedProfiles,
} from '../agents/resolve.js';
import type { AgentProfile, AgentSource } from '../agents/resolve.js';
import { createClient, createWorkbench, stateSignature } from '../sdk/index.js';
import type { Client, Workbench } from '../sdk/index.js';

export interface ApiResult {
  ok: boolean;
  data?: unknown;
  error?: string;
}

// ---- 当前 Agent 与 SDK 对象 ----

// 请求的名字（可能是别名或大小写不同的写法，原样显示）：main.ts 设置的启动结果优先；
// 未设置时（只有测试会这样）按显式规则：--agent 参数 > SKILLS_AGENT > workbuddy。
function currentAgentName(): string {
  return getStartupResolution()?.name ?? explicitAgent(process.argv, process.env) ?? process.env.SKILLS_AGENT ?? DEFAULT_AGENT;
}

let baseClient: Client | undefined;
function client(root?: string): Client {
  baseClient ??= createClient({ agent: currentAgentName() });
  return baseClient.withProjectRoot(root);
}

// 指定 Agent 的 client（首次引导要逐个检测到的 Agent 导入技能）；不给 agent 时用启动时确定的默认 Agent。
function clientOf(agent: unknown, root?: string): Client {
  if (agent === undefined || agent === null || agent === '') return client(root);
  assertKnownAgent(agent);
  const c = client(root).context;
  return createClient({ agent: String(agent), home: c.home, env: c.env, platform: c.platform, projectRoot: root });
}

// MCP 定义的整体校验：stdio 要有 command，remote 要有 http(s) 地址，env 与 headers 的值必须是字符串。
// 不合法时抛错，由 dispatch 转成 ok:false。
function checkMcp(def: unknown): void {
  const bad = (m: string): never => {
    throw new Error(`MCP 定义不合法：${m}`);
  };
  if (!def || typeof def !== 'object') return bad('缺少定义。');
  const d = def as Record<string, unknown>;
  if (typeof d.name !== 'string' || !d.name.trim()) return bad('名称不能为空。');
  if (d.type === 'stdio') {
    if (typeof d.command !== 'string' || !d.command.trim()) return bad('stdio 类型需要 command。');
  } else if (d.type === 'remote') {
    if (typeof d.url !== 'string' || !/^https?:\/\/\S+$/i.test(d.url)) return bad('remote 类型需要 http(s) 地址。');
  } else return bad('类型必须是 stdio 或 remote。');
  if (d.args !== undefined && !(Array.isArray(d.args) && d.args.every((a) => typeof a === 'string'))) return bad('args 必须是字符串数组。');
  for (const k of ['env', 'headers'] as const) {
    const v = d[k];
    if (v === undefined) continue;
    if (!v || typeof v !== 'object' || Array.isArray(v) || !Object.values(v).every((x) => typeof x === 'string')) return bad(`${k} 的值必须是字符串。`);
  }
}

// agent 参数只接受已知的 Agent 名：未知名字会落到模板适配器，路径由名字拼出来，不能让渲染层随意构造。
function assertKnownAgent(agent: unknown): asserts agent is string {
  if (typeof agent !== 'string' || !profiles().some((x) => x.name === agent)) throw new Error(`未知的 Agent：${String(agent)}`);
}

// 覆盖路径的预检：必须是绝对路径；技能目录要已经存在，MCP 与模型文件的所在目录要已经存在（文件本身可以还没有）。
// 不合法时抛错，由 dispatch 转成 ok:false。SDK 的 setAgentPath 不查路径是否存在，界面在这里拦住。
function checkAgentPath(facet: unknown, path: unknown): void {
  if (typeof path !== 'string' || !isAbsolute(path)) throw new Error('路径必须是绝对路径。');
  const dir = facet === 'skills' ? path : dirname(path);
  if (!existsSync(dir)) throw new Error(`路径不存在：${dir}`);
}

function workbench(root?: string): Workbench {
  const c = client(root).context;
  return createWorkbench({ home: c.home, env: c.env, platform: c.platform, projectRoot: root });
}

let profilesCache: AgentProfile[] | undefined;
function profiles(): AgentProfile[] {
  profilesCache ??= knownProfiles();
  return profilesCache;
}

function currentSource(): AgentSource {
  const res = getStartupResolution();
  if (res) return res.source;
  return explicitAgent(process.argv, process.env) ? 'explicit' : 'default';
}

// ---- 业务失败状态 → 错误文字 ----
// SDK 的结果用 status 表示预期的业务失败；列在这里的状态转成 ok:false（data 仍带完整结果，界面可以显示细节），
// 其余状态（ok、preview、needs-model-choice 等）作为数据原样返回。
const REFUSED: Record<string, string> = {
  duplicate: '已存在。',
  missing: '不存在。',
  'scene-missing': '场景不存在。',
  'not-found': '未找到。',
  'agent-not-migrated': '该 Agent 尚未迁移到场景模型。',
  'no-project-root': '当前范围不是已识别的项目。',
  'scene-exists': '场景已存在。',
  'invalid-name': '名称不合法。',
  'unsupported-facet': '该 Agent 不支持这个配置面。',
  'unknown-key': '未知的设置项。',
  conflict: '与现有内容冲突。',
  'undefined-mcp': 'MCP 定义未注册，请先在 MCP 页新增。',
  'source-error': '来源有误。',
  'source-unreadable': '来源无法读取。',
  'lock-error': '锁文件无法读取。',
  'invalid-tier': '档位不合法。',
  'general-protected': 'general 场景不能删除。',
  'agents-toml-invalid': 'agents.toml 无法解析。',
  'unknown-scene': '场景不存在。',
  'unknown-preset': '档位预设不存在。',
  'unknown-agent': '未知的 Agent。',
  'skill-missing': '注册表里没有这个技能。',
  referenced: '仍被场景引用。',
  'range-unsatisfied': '版本范围不可满足。',
  'path-missing': '路径不存在。',
  'override-needs-agent': '覆盖需要指定 Agent。',
  'not-subscribed': '场景没有订阅它。',
  'not-registered': '未登记。',
  'not-pinned': '该项目没有固定场景。',
  'not-in-source': '来源里没有这个技能。',
  'not-in-registry': '注册表里没有这个技能。',
  'need-version': '需要点名版本。',
  'need-name': '需要名称。',
  'mcp-not-enabled': '场景没有启用这个 MCP。',
  'mcp-missing': 'MCP 定义不存在。',
  'mcp-already': '场景已启用这个 MCP。',
  'invalid-value': '取值不合法。',
  'invalid-file': '文件不合法。',
  invalid: '输入不合法。',
  'in-use': '正在使用。',
  error: '操作出错。',
  blocked: '操作被阻止。',
  failed: '操作失败。',
  'migration-required': '配置尚未迁移到场景模型（SKILLS_NO_MIGRATE=1），不能写入。',
  'already-registered': '已登记。',
  ambiguous: '同名同版本有多个目录，无法确定要处理哪一个。',
  'scene-ambiguous': '场景名有歧义。',
  subscribed: '仍被场景订阅，未执行；确认强制执行后才会卸载。',
};

function failureText(r: Record<string, unknown>): string {
  const detail = [r.message, r.reason, r.error].find((x) => typeof x === 'string') as string | undefined;
  const base = REFUSED[String(r.status)] ?? `操作被拒绝（${String(r.status)}）。`;
  if (r.status === 'in-use') {
    const agents = Array.isArray(r.agents) ? r.agents.map(String) : [];
    const projects = Array.isArray(r.projects) ? r.projects.map(String) : [];
    const who = [agents.length ? `Agent：${agents.join('、')}` : '', projects.length ? `项目：${projects.join('、')}` : ''].filter(Boolean).join('；');
    return `${base}场景 ${String(r.scene ?? '')} 正被使用（${who}）。先切换或取消固定后再删除。`;
  }
  if (r.status === 'ambiguous' && Array.isArray(r.dirs)) return `${base}${r.dirs.map(String).join('；')}`;
  return detail ? `${base}${detail}` : base;
}

function result(value: unknown): ApiResult {
  if (value && typeof value === 'object' && 'status' in value && typeof (value as { status: unknown }).status === 'string') {
    const r = value as Record<string, unknown>;
    if (String(r.status) in REFUSED) return { ok: false, error: failureText(r), data: value };
  }
  return { ok: true, data: value };
}

// ---- 方法 ----

type Params = Record<string, any>;
type Handler = (p: Params, root: string | undefined) => unknown | Promise<unknown>;

function agentRows(root: string | undefined) {
  const c = client(root).context;
  const listing = client(root).config.agents().agents;
  const bench = workbench(root);
  const migrated = bench.migrated();
  return listing.map((a) => {
    let links: unknown;
    let activeScene: string | undefined;
    if (a.detected) {
      const ac = createClient({ agent: a.name, home: c.home, env: c.env, platform: c.platform, projectRoot: root });
      try {
        links = ac.links.status(root ? 'project' : 'global');
      } catch (e) {
        links = { error: e instanceof Error ? e.message : String(e) };
      }
      if (migrated) {
        try {
          activeScene = (ac.scene.listScenes() as { active?: string }).active;
        } catch {
          /* 该 Agent 的配置读不出时不显示场景 */
        }
      }
    }
    return { ...a, links, activeScene };
  });
}

const handlers: Record<string, Handler> = {
  // ---- 工作台 ----
  'workbench.state': (_p, root) => {
    const agents = agentRows(root);
    const migrated = workbench(root).migrated();
    return {
      agent: currentAgentName(),
      migration: client(root).migrate.notice(),
      migrated,
      configured: migrated || agents.some((a) => a.configured), // 没有任何配置时界面显示首次使用引导
      overview: client(root).settings.overview(),
      agents,
      projects: client(root).projects.list(),
    };
  },
  'workbench.use': (p, root) =>
    workbench(root).use(p.unpin ? undefined : p.scene, { dryRun: p.dryRun !== false, scope: p.scope === 'project' ? 'project' : 'global', unpin: Boolean(p.unpin), keep: Boolean(p.keep) }),
  'workbench.sync': (p, root) =>
    workbench(root).sync({ prune: Boolean(p.prune), dryRun: p.dryRun !== false, globalOnly: Boolean(p.globalOnly), projectOnly: Boolean(p.projectOnly) }),
  'workbench.init': () => client().registry.init(),
  'migrate.run': (p, root) => client(root).migrate.run({ apply: Boolean(p.apply) }),
  'migrate.rollback': (p, root) => client(root).migrate.rollback({ apply: Boolean(p.apply) }),
  'projects.list': (_p, root) => client(root).projects.list(),
  'projects.add': (p, root) => client(root).projects.add(String(p.path)),
  'projects.remove': (p, root) => client(root).projects.remove(String(p.path)),

  // ---- 场景 ----
  'scene.list': (_p, root) => client(root).scene.listScenes(),
  'scene.show': (p, root) => client(root).scene.show(p.name),
  'scene.add': (p, root) => client(root).scene.addScene(p.name, { from: p.from }),
  'scene.remove': (p, root) => client(root).scene.removeScene(p.name),
  'scene.rename': (p, root) => client(root).scene.rename(p.from, p.to),
  'scene.setModel': (p, root) => client(root).scene.setModel(p.name, { tier: p.tier, override: Boolean(p.override) }),
  'scene.addMcp': (p, root) => client(root).scene.addMcp(p.name, p.mcp, { override: Boolean(p.override) }),
  'scene.removeMcp': (p, root) => client(root).scene.removeMcp(p.name, p.mcp, { override: Boolean(p.override) }),
  'scene.addSkill': (p, root) => workbench(root).add(p.skill, { scene: p.scene, project: Boolean(p.project) }),
  'scene.removeSkill': (p, root) => workbench(root).remove(p.skill, { scene: p.scene, project: Boolean(p.project) }),
  'scene.capture': (p, root) => client(root).scene.capture(p.name, { fromAgent: (assertKnownAgent(p.fromAgent), p.fromAgent), modelTier: p.modelTier, keepModel: Boolean(p.keepModel), apply: Boolean(p.apply) }),
  'scene.export': (p, root) => client(root).scene.export(p.name, { allowSecrets: Boolean(p.allowSecrets) }),
  'scene.import': (p, root) => client(root).scene.import(String(p.text), { as: p.as, apply: Boolean(p.apply) }),

  // ---- 技能库 ----
  'library.list': (_p, root) => client(root).registry.list(),
  'library.why': (p, root) => client(root).registry.why(p.name),
  'library.install': (p, root) => client(root).registry.install({ source: p.source, apply: Boolean(p.apply), skills: p.skills, all: Boolean(p.all) }),
  'library.import': (p, root) => clientOf(p.agent, root).registry.import({ apply: Boolean(p.apply), projectOnly: Boolean(p.projectOnly) }),
  'library.update': (p, root) => client(root).registry.update({ name: p.name, apply: Boolean(p.apply) }),
  'library.uninstall': (p, root) => client(root).registry.uninstall({ target: p.target, apply: Boolean(p.apply), force: Boolean(p.force) }),
  'library.orphans': (_p, root) => client(root).registry.orphans(),

  // ---- MCP ----
  'mcp.list': (_p, root) => client(root).mcp.list(),
  'mcp.add': (p, root) => (checkMcp(p.def), client(root).mcp.add(p.def)),
  'mcp.edit': (p, root) => {
    // 按“合并后的整体”校验：只改 type 而缺 url/command 的编辑会被拒绝
    const cur = client(root).mcp.list().find((m) => m.name === p.name);
    if (!cur) return client(root).mcp.edit(p.name, {});
    const { name: _ignored, ...patch } = (p.patch ?? {}) as Record<string, unknown>; // 名称不能经编辑改动
    void _ignored;
    const merged: Record<string, unknown> = { ...cur.def };
    for (const [k, v] of Object.entries(patch)) if (v !== undefined) merged[k] = v;
    checkMcp(merged);
    return client(root).mcp.edit(p.name, patch);
  },
  'mcp.remove': (p, root) => client(root).mcp.remove(p.name, { force: Boolean(p.force) }),

  // ---- Agent 与设置 ----
  getAgents: () => {
    const all = profiles();
    return {
      current: currentAgentName(),
      profiles: all.map((x) => x.name),
      source: currentSource(),
      agents: listAgents(orderedProfiles(all, builtinOrder()), client().context.adapter.name),
    };
  },
  'agents.list': (_p, root) => client(root).config.agents(),
  'agents.setPath': (p, root) => {
    assertKnownAgent(p.agent);
    checkAgentPath(p.facet, p.path);
    return client(root).config.setAgentPath(p.agent, p.facet, p.path);
  },
  'settings.get': (p, root) => clientOf(p.agent, root).config.get(p.key),
  'settings.set': (p, root) => clientOf(p.agent, root).config.set(String(p.key), String(p.value)),

  // ---- 健康与备份 ----
  // 健康检查、修复与备份按 Agent 作用（视图、投影文件各 Agent 不同）；不给 agent 时用默认 Agent
  'health.check': (p, root) => clientOf(p.agent, root).doctor.check(),
  'health.fix': (p, root) => clientOf(p.agent, root).doctor.fix(),
  'backups.list': (p, root) => clientOf(p.agent, root).backups.list(),
  'backups.restore': (p, root) => clientOf(p.agent, root).backups.restore(String(p.ref), { apply: Boolean(p.apply) }),
};

// 安装与更新要下载，所以统一用异步调度；调用方（main.ts）直接 await。
// 只读方法：不改变任何状态，调用后不使缓存失效。未列出的方法一律视为写操作（保守）。
const READ_ONLY = new Set([
  'workbench.state', 'projects.list', 'scene.list', 'scene.show', 'library.list', 'library.why', 'library.orphans',
  'mcp.list', 'agents.list', 'settings.get', 'backups.list', 'health.check',
]);
// 慢的状态接口做持久缓存（到应用重启为止）：切换页面时立即返回缓存，再在后台用文件状态快速检查是否有外部改动。
const CACHED = new Set(['workbench.state', 'library.list']);
// 任何写操作都会递增 generation：应用内的改动让缓存立即失效，下一次读取重新计算。
let generation = 0;
type CacheEntry = { gen: number; sig: string; value: ApiResult };
const stateCache = new Map<string, CacheEntry>();
const revalidating = new Set<string>();
let onStateChanged: (() => void) | undefined;

// 主进程注册：后台检查到变化并刷新缓存后通知界面。
export function setStateChangedListener(fn: () => void): void {
  onStateChanged = fn;
}

// 后台检查：签名没变直接结束；变了才重新计算、更新缓存并通知界面。
function revalidate(key: string, method: string, params: Params, root: string | undefined): void {
  if (revalidating.has(key)) return;
  revalidating.add(key);
  setImmediate(async () => {
    try {
      const entry = stateCache.get(key);
      if (!entry || entry.gen !== generation) return;
      const sig = stateSignature(profiles().map((p) => p.name), root);
      if (sig === entry.sig) return;
      const gen = generation;
      const value = result(await handlers[method](params, root));
      if (gen === generation && value.ok) {
        stateCache.set(key, { gen, sig, value });
        onStateChanged?.();
      }
    } catch {
      /* 后台检查失败不影响界面；下一次读取会照常计算 */
    } finally {
      revalidating.delete(key);
    }
  });
}

export async function dispatch(method: string, params: Params = {}): Promise<ApiResult> {
  const handler = Object.hasOwn(handlers, method) ? handlers[method] : undefined;
  if (!handler) return { ok: false, error: `未知方法: ${method}` };
  const root = typeof params.projectRoot === 'string' && params.projectRoot ? params.projectRoot : undefined;
  const cacheable = CACHED.has(method);
  const key = cacheable ? `${method}|${JSON.stringify(params)}` : '';
  if (cacheable) {
    const hit = stateCache.get(key);
    if (hit && hit.gen === generation) {
      revalidate(key, method, params, root);
      return hit.value;
    }
  }
  const readOnly = READ_ONLY.has(method);
  const gen = generation;
  if (!readOnly) generation++; // 写操作开始前失效
  try {
    const sigBefore = cacheable ? stateSignature(profiles().map((p) => p.name), root) : '';
    const r = result(await handler(params, root));
    if (!readOnly) generation++; // 写操作结束后再失效，防止并发读取把旧结果存进缓存
    if (cacheable && r.ok && gen === generation) stateCache.set(key, { gen, sig: sigBefore, value: r });
    return r;
  } catch (e) {
    if (!readOnly) generation++;
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// harness 投影器：把 harness 预设（MCP + 模型）投影到目标 agent 的配置文件。
//
// 与 materialize.ts 的「备份 → 重建」心智对齐，但 MCP 采用【合并重建】而非整体覆盖：
// 只移除「上次由 harness 管理的 server 名集合」（记录在 harness.lock），保留用户手写
// 的 server——对齐本项目「非受管内容受保护」原则。
//
// 领域知识不写死在投影器里：MCP 路径与模型格式差异全部来自 profile 元数据
// （mcpConfigPaths / modelConfig），新增 agent 只需补 profile 表。

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { parse as parseToml } from 'smol-toml';
import { dirname } from 'node:path';
import { readProjectionLock, writeProjectionLock } from './lock.js';
import type { ProjectionLock, ProjectionTarget } from './lock.js';
import type { AgentProfile, ModelConfig } from './adapters/schema.js';
import type { MCPDefinition } from './types.js';

export interface ProjectResult {
  actions: string[];
  warnings: string[];
  errors: string[];
  backup?: string;
  target?: string;
}

export interface ProjectMcpOptions {
  name: string; // harness 名（写入 harness.lock 供 restore 匹配）
  definitions: Record<string, MCPDefinition>; // 定义库（来自 config.mcp）
  enabled: string[]; // harness 启用的 server 名
  profile: AgentProfile;
  target: string; // 目标 .mcp.json 路径（调用方决定项目级/用户级）
  lockPath: string; // harness.lock 路径（来自 AgentContext.paths.harnessLockFile）
  dryRun: boolean;
}

export interface ProjectModelOptions {
  name: string; // harness 名（写入 harness.lock 供 restore 匹配）
  model: string;
  profile: AgentProfile;
  target?: string; // 模型配置文件路径（ui-only 时忽略）
  lockPath: string;
  dryRun: boolean;
}

function timestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

// 备份文件到 <file>.bak.<ts>；dryRun 或文件不存在返回 ''。
function backupFile(file: string, dryRun: boolean): string {
  if (dryRun || !existsSync(file)) return '';
  const bak = `${file}.bak.${timestamp()}`;
  copyFileSync(file, bak);
  return bak;
}

// 原子写 JSON（临时文件 + rename，复用 lock 的防半写模式）
function writeJsonAtomic(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const tempPath = `${file}.tmp.${process.pid}`;
  writeFileSync(tempPath, JSON.stringify(data, null, 2) + '\n');
  renameSync(tempPath, file);
}

// 读取 JSON；不存在或解析失败返回 undefined（不中断流程）。
function readJson(file: string): Record<string, any> | undefined {
  if (!existsSync(file)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return undefined;
  }
}

// 把 MCP 定义转成各工具通用的 mcpServers 条目（stdio 带 type/command，remote 带 url/headers）。
export function toMcpServerEntry(def: MCPDefinition): Record<string, unknown> {
  if (def.type === 'remote') {
    const entry: Record<string, unknown> = {};
    if (def.url) entry.url = def.url;
    if (def.headers && Object.keys(def.headers).length) entry.headers = def.headers;
    if (def.description) entry.description = def.description;
    return entry;
  }
  const entry: Record<string, unknown> = { type: 'stdio', command: def.command ?? '' };
  if (def.args?.length) entry.args = def.args;
  if (def.env && Object.keys(def.env).length) entry.env = def.env;
  if (def.description) entry.description = def.description;
  return entry;
}

// ---- 投影摘要（registry-foundation D13）----
// 投影时把“本工具写进目标文件的内容”的摘要记进 harness.lock；健康检查从目标文件重算同样的摘要来判断是否被外部改动。
// 比较的是文件与上次写入的内容，不是文件与当前定义，所以“定义改了但还没重新投影”不会被当成外部改动。

// 键按字典序排列后序列化，使摘要与键的顺序、文件排版无关。
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const sha256 = (text: string): string => `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;

// 受管 MCP 条目的摘要：只看 managed 列出的条目，按名称排序；缺失的条目记为 null。
export function mcpDigestOf(servers: Record<string, unknown>, managed: readonly string[]): string {
  const names = [...managed].sort();
  return sha256(canonical(names.map((n) => [n, servers[n] ?? null])));
}

// 模型字段的摘要：只看本工具写入的字段。形状不支持时返回 undefined。
export function modelDigestOf(content: Record<string, any>, mc: ModelConfig, model: string): string | undefined {
  if (mc.shape === 'codebuddy-models') {
    const models = Array.isArray(content.models) ? content.models : [];
    const entry = models.find((m: any) => m && m.id === model) ?? null;
    return sha256(canonical({ availableModels: content.availableModels ?? null, entry }));
  }
  if (mc.shape === 'claude-settings' || mc.shape === 'codex-toml') return sha256(canonical({ value: content[mc.field ?? 'model'] ?? null }));
  return undefined;
}

// 读目标文件：.toml 按 TOML 解析（Codex），其余按 JSON。不存在或无法解析时返回 undefined。
function readDoc(file: string): Record<string, any> | undefined {
  if (!file.toLowerCase().endsWith('.toml')) return readJson(file);
  if (!existsSync(file)) return undefined;
  try {
    return parseToml(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as Record<string, any>;
  } catch {
    return undefined;
  }
}

// 从目标文件重算。文件不存在或无法解析时返回 undefined。
export function currentMcpDigest(file: string, managed: readonly string[]): string | undefined {
  const doc = readDoc(file);
  if (!doc) return undefined;
  const servers = file.toLowerCase().endsWith('.toml') ? doc.mcp_servers : doc.mcpServers;
  return mcpDigestOf(servers && typeof servers === 'object' && !Array.isArray(servers) ? servers : {}, managed);
}

export function currentModelDigest(file: string, mc: ModelConfig, model: string): string | undefined {
  const doc = readDoc(file);
  return doc ? modelDigestOf(doc, mc, model) : undefined;
}

// 投影记录按目标文件更新（scene-model 任务 2.7）。只改本次投影的那个文件的记录，其他文件的记录原样保留。
// 备份路径的规则（I-003，方案 A，按文件）：
// - 本次投影没有产生备份（目标文件原本不存在）→ 清空，避免之后用过时的备份覆盖当前文件；
// - 该文件上一次也是同一投影者（迁移前为 harness 名）投影的 → 保留最早的备份，restore 回到第一次投影之前的内容；
// - 其余情况（换了投影者、此前没有备份）→ 记录本次的备份。
type TargetPatch =
  | { side: 'mcp'; backup?: string; managed: string[]; mcpDigest?: string }
  | { side: 'model'; backup?: string; model: string; modelDigest?: string };

function updateTarget(prev: ProjectionLock | undefined, owner: string, file: string, patch: TargetPatch): ProjectionLock {
  const old = prev?.targets.find((t) => t.file === file);
  const rest = (prev?.targets ?? []).filter((t) => t.file !== file);
  const backup = patch.backup ? (old?.scene === owner && old.backup ? old.backup : patch.backup) : undefined;
  const t: ProjectionTarget = {
    file,
    mcp: Boolean(old?.mcp) || patch.side === 'mcp',
    modelSide: Boolean(old?.modelSide) || patch.side === 'model',
    managed: patch.side === 'mcp' ? patch.managed : old?.managed ?? [],
    mcpDigest: patch.side === 'mcp' ? patch.mcpDigest : old?.mcpDigest,
    model: patch.side === 'model' ? patch.model : old?.model,
    modelDigest: patch.side === 'model' ? patch.modelDigest : old?.modelDigest,
    backup,
    scene: owner,
  };
  return { harness: owner, targets: [t, ...rest] };
}

// MCP 投影：合并重建目标 .mcp.json。
export function projectMcp(opts: ProjectMcpOptions): ProjectResult {
  const { name, definitions, enabled, profile, target, lockPath, dryRun } = opts;
  const result: ProjectResult = { actions: [], warnings: [], errors: [], target };

  if (!profile.mcpConfigPaths) {
    result.warnings.push(`agent ${profile.name} 未配置 MCP 投影路径，跳过 MCP 投影`);
    return result;
  }
  // 旧的 harness 投影只会写 JSON；TOML 目标（Codex）只由场景模型的投影写入（scene-model 任务 5.4）
  if (target.toLowerCase().endsWith('.toml')) {
    result.warnings.push(`agent ${profile.name} 的 MCP 配置是 TOML，旧的 harness 投影不写入；迁移到场景模型后用 skills use 投影`);
    return result;
  }

  // 先读 lock：损坏则在改动任何文件之前报错返回
  let prevLock: ProjectionLock | undefined;
  try {
    prevLock = readProjectionLock(lockPath);
  } catch (e) {
    result.errors.push(e instanceof Error ? e.message : String(e));
    return result;
  }

  const existing = readJson(target) ?? { mcpServers: {} };
  const rawServers = existing.mcpServers;
  const servers: Record<string, unknown> =
    rawServers && typeof rawServers === 'object' && !Array.isArray(rawServers)
      ? rawServers
      : (() => {
          result.warnings.push(`目标 ${target} 缺少 mcpServers 字段，按空对象重建`);
          return {};
        })();
  // 只移除这个文件自己的受管条目（按目标文件的记录）
  const managed = new Set(prevLock?.targets.find((t) => t.file === target)?.managed ?? []);

  // 解析启用的定义：缺失的定义警告并跳过（对齐 resolver 的 lenient 语义）
  const defs: MCPDefinition[] = [];
  for (const name of enabled) {
    const def = definitions[name];
    if (!def) {
      result.warnings.push(`跳过缺失 MCP 定义 ${name}`);
      continue;
    }
    defs.push(def);
  }

  // 移除上次由 harness 管理的 server（保留手工 server）
  for (const name of [...managed]) {
    if (!(name in servers)) continue;
    if (dryRun) result.actions.push(`[dry-run] 将移除 harness 管理的 server ${name}`);
    else delete servers[name];
  }

  // 写入当前启用的 server
  for (const def of defs) {
    if (dryRun) {
      result.actions.push(`[dry-run] 将写入 server ${def.name} -> ${target}`);
    } else {
      servers[def.name] = toMcpServerEntry(def);
    }
  }

  if (!dryRun) {
    let mcpDigest: string | undefined;
    if (defs.length || existsSync(target)) {
      const bak = backupFile(target, dryRun);
      if (bak) {
        result.backup = bak;
        result.actions.push(`已备份 ${target} -> ${bak}`);
      }
      writeJsonAtomic(target, { ...existing, mcpServers: servers });
      result.actions.push(`已写入 ${defs.length} 个 MCP server -> ${target}`);
      mcpDigest = mcpDigestOf(servers, defs.map((d) => d.name));
    } else {
      result.actions.push('启用的 MCP 列表为空且目标不存在，跳过写入');
    }
    const nextLock = updateTarget(prevLock, name, target, {
      side: 'mcp',
      backup: result.backup,
      managed: defs.map((d) => d.name),
      mcpDigest,
    });
    writeProjectionLock(nextLock, lockPath);
  }

  return result;
}

// 模型投影：按 profile.modelConfig 分档。
//   - file + codebuddy-models：models.json 的 models 数组确保目标模型存在，availableModels 收窄；
//   - file + claude-settings：settings.json 顶层 model 字段（单值覆盖）；
//   - ui-only：不写文件，输出 UI 选择提示（明示降级）。
export function projectModel(opts: ProjectModelOptions): ProjectResult {
  const { name, model, profile, target, lockPath, dryRun } = opts;
  const result: ProjectResult = { actions: [], warnings: [], errors: [], target };
  const mc = profile.modelConfig;

  if (!mc) {
    result.warnings.push(`agent ${profile.name} 未配置模型投影方式，跳过模型投影`);
    return result;
  }
  if (mc.shape === 'codex-toml') {
    result.warnings.push(`agent ${profile.name} 的模型配置是 TOML，旧的 harness 投影不写入；迁移到场景模型后用 skills use 投影`);
    return result;
  }
  if (mc.kind === 'ui-only') {
    result.actions.push(`提示：请在 ${profile.name} 的 UI 中选择模型 ${model}（本工具不写入模型配置）`);
    return result;
  }
  if (!target) {
    result.errors.push(`agent ${profile.name} 的模型投影缺少目标路径`);
    return result;
  }

  // 先读 lock：损坏则在备份和写入之前报错返回
  let prevLock: ProjectionLock | undefined;
  try {
    prevLock = readProjectionLock(lockPath);
  } catch (e) {
    result.errors.push(e instanceof Error ? e.message : String(e));
    return result;
  }

  const existing = readJson(target) ?? {};
  const bak = backupFile(target, dryRun);
  if (bak) {
    result.backup = bak;
    result.actions.push(`已备份 ${target} -> ${bak}`);
  }

  let written: Record<string, any> | undefined;
  if (mc.shape === 'codebuddy-models') {
    const models = Array.isArray(existing.models) ? existing.models : [];
    if (!models.some((m: any) => m && m.id === model)) models.push({ id: model, name: model });
    if (dryRun) {
      result.actions.push(`[dry-run] 将写入模型 ${model} 并收窄 availableModels -> ${target}`);
    } else {
      written = { ...existing, models, availableModels: [model] };
      writeJsonAtomic(target, written);
      result.actions.push(`已写入模型 ${model}（availableModels 收窄为 [${model}]）-> ${target}`);
    }
  } else if (mc.shape === 'claude-settings') {
    const field = mc.field ?? 'model';
    if (dryRun) {
      result.actions.push(`[dry-run] 将设置 ${target} 的 ${field} = ${model}`);
    } else {
      written = { ...existing, [field]: model };
      writeJsonAtomic(target, written);
      result.actions.push(`已设置 ${target} 的 ${field} = ${model}`);
    }
  } else {
    result.warnings.push(`agent ${profile.name} 的模型形状 ${mc.shape} 未实现投影，跳过`);
    return result;
  }

  if (!dryRun) {
    const nextLock = updateTarget(prevLock, name, target!, {
      side: 'model',
      backup: result.backup,
      model,
      modelDigest: written ? modelDigestOf(written, mc, model) : undefined,
    });
    writeProjectionLock(nextLock, lockPath);
  }

  return result;
}

// 从备份恢复单个配置文件（restore）。
export function harnessRestore(backupPath: string, target: string): string[] {
  const actions: string[] = [];
  if (!existsSync(backupPath)) {
    actions.push(`备份不存在: ${backupPath}`);
    return actions;
  }
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(backupPath, target);
  actions.push(`已恢复 ${target} <- ${backupPath}`);
  return actions;
}

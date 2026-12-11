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
import { dirname } from 'node:path';
import { readHarnessLock, writeHarnessLock } from './lock.js';
import type { AgentProfile } from './adapters/schema.js';
import type { HarnessLock, MCPDefinition } from './types.js';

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
function toMcpServerEntry(def: MCPDefinition): Record<string, unknown> {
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

// 备份路径的规则（I-003，方案 A）：
// - 本次投影没有产生备份（目标文件原本不存在）→ 清空，避免之后用过时的备份覆盖当前文件；
// - 同一 harness、同一目标文件连续投影 → 保留最早的备份，restore 回到第一次投影之前的内容；
// - 其余情况（切换 harness、目标文件变了、此前没有备份）→ 记录本次的备份。
function nextBackup(
  sameHarness: boolean,
  prevFile: string | undefined,
  prevBackup: string | undefined,
  file: string | undefined,
  backup: string | undefined,
): string | undefined {
  if (!backup) return undefined;
  return sameHarness && prevBackup && prevFile === file ? prevBackup : backup;
}

// 合并 harness lock：projectMcp / projectModel 各自更新自己这一侧，取本次投影的值。
// 另一侧描述的是目标文件里仍然存在的内容（受管 MCP 条目、已写入的模型），照旧保留；
// 但切换到另一个 harness 时另一侧的备份不沿用，由那一侧自己的投影重新记录。
function mergeLock(
  prev: HarnessLock | undefined,
  patch: Partial<HarnessLock> & { harness: string },
  side: 'mcp' | 'model',
): HarnessLock {
  const same = prev?.harness === patch.harness;
  const base: HarnessLock = {
    schema: '1',
    harness: patch.harness,
    scene: patch.scene,
    projectRoot: patch.projectRoot,
    mcpFile: prev?.mcpFile,
    mcpBackup: same ? prev?.mcpBackup : undefined,
    managedMcp: prev?.managedMcp ?? [],
    modelFile: prev?.modelFile,
    modelBackup: same ? prev?.modelBackup : undefined,
    model: prev?.model,
  };
  if (side === 'mcp') {
    return {
      ...base,
      mcpFile: patch.mcpFile,
      mcpBackup: nextBackup(same, prev?.mcpFile, prev?.mcpBackup, patch.mcpFile, patch.mcpBackup),
      managedMcp: patch.managedMcp ?? [],
    };
  }
  return {
    ...base,
    modelFile: patch.modelFile,
    modelBackup: nextBackup(same, prev?.modelFile, prev?.modelBackup, patch.modelFile, patch.modelBackup),
    model: patch.model,
  };
}

// MCP 投影：合并重建目标 .mcp.json。
export function projectMcp(opts: ProjectMcpOptions): ProjectResult {
  const { name, definitions, enabled, profile, target, lockPath, dryRun } = opts;
  const result: ProjectResult = { actions: [], warnings: [], errors: [], target };

  if (!profile.mcpConfigPaths) {
    result.warnings.push(`agent ${profile.name} 未配置 MCP 投影路径，跳过 MCP 投影`);
    return result;
  }

  // 先读 lock：损坏则在改动任何文件之前报错返回
  let prevLock: HarnessLock | undefined;
  try {
    prevLock = readHarnessLock(lockPath);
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
  const managed = new Set(prevLock?.managedMcp ?? []);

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
    if (defs.length || existsSync(target)) {
      const bak = backupFile(target, dryRun);
      if (bak) {
        result.backup = bak;
        result.actions.push(`已备份 ${target} -> ${bak}`);
      }
      writeJsonAtomic(target, { ...existing, mcpServers: servers });
      result.actions.push(`已写入 ${defs.length} 个 MCP server -> ${target}`);
    } else {
      result.actions.push('启用的 MCP 列表为空且目标不存在，跳过写入');
    }
    const nextLock = mergeLock(prevLock, {
      harness: name,
      mcpFile: target,
      mcpBackup: result.backup,
      managedMcp: defs.map((d) => d.name),
    }, 'mcp');
    writeHarnessLock(nextLock, lockPath);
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
  if (mc.kind === 'ui-only') {
    result.actions.push(`提示：请在 ${profile.name} 的 UI 中选择模型 ${model}（本工具不写入模型配置）`);
    return result;
  }
  if (!target) {
    result.errors.push(`agent ${profile.name} 的模型投影缺少目标路径`);
    return result;
  }

  // 先读 lock：损坏则在备份和写入之前报错返回
  let prevLock: HarnessLock | undefined;
  try {
    prevLock = readHarnessLock(lockPath);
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

  if (mc.shape === 'codebuddy-models') {
    const models = Array.isArray(existing.models) ? existing.models : [];
    if (!models.some((m: any) => m && m.id === model)) models.push({ id: model, name: model });
    if (dryRun) {
      result.actions.push(`[dry-run] 将写入模型 ${model} 并收窄 availableModels -> ${target}`);
    } else {
      writeJsonAtomic(target, { ...existing, models, availableModels: [model] });
      result.actions.push(`已写入模型 ${model}（availableModels 收窄为 [${model}]）-> ${target}`);
    }
  } else if (mc.shape === 'claude-settings') {
    const field = mc.field ?? 'model';
    if (dryRun) {
      result.actions.push(`[dry-run] 将设置 ${target} 的 ${field} = ${model}`);
    } else {
      writeJsonAtomic(target, { ...existing, [field]: model });
      result.actions.push(`已设置 ${target} 的 ${field} = ${model}`);
    }
  } else {
    result.warnings.push(`agent ${profile.name} 的模型形状 ${mc.shape} 未实现投影，跳过`);
    return result;
  }

  if (!dryRun) {
    const nextLock = mergeLock(prevLock, {
      harness: name,
      modelFile: target,
      modelBackup: result.backup,
      model,
    }, 'model');
    writeHarnessLock(nextLock, lockPath);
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

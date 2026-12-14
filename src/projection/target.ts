// 投影：按目标文件的一次读改写（scene-model design D8，任务 5.1）。
// 同一 Agent、同一范围下 MCP 与模型落在同一文件时，合并为一次读、改、写，只做一次备份，投影记录一条（mcp+model）。
// 每个文件只删除自己记录里的受管条目；同名而不受管的条目跳过并告警（--adopt 才接管）；文件无法解析时报错、不覆盖。
import { copyFileSync, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { AgentProfile, ModelConfig } from '../adapters/schema.js';
import { readProjectionLock, writeProjectionLock } from '../lock.js';
import type { ProjectionLock, ProjectionTarget } from '../lock.js';
import type { MCPDefinition } from '../types.js';
import { ProjectionUnsafe } from './errors.js';
import { jsonWriter } from './json.js';
import { tomlWriter } from './toml.js';

export interface TargetWriter<S> {
  load(file: string): { ok: true; state: S } | { ok: false; error: string };
  serverNames(s: S): string[];
  applyMcp(s: S, remove: string[], add: MCPDefinition[]): void;
  applyModel(s: S, mc: ModelConfig, model: string): void;
  render(s: S): string; // 失败时抛 ProjectionUnsafe
  warnings(s: S): string[];
  mcpDigest(s: S, managed: string[]): string | undefined;
  modelDigest(s: S, mc: ModelConfig, model: string): string | undefined;
}

export { ProjectionUnsafe };

export interface TargetRequest {
  file: string;
  mcp?: MCPDefinition[]; // 缺省：不动 MCP；空数组：移除该文件的受管条目
  model?: { mc: ModelConfig; name: string }; // 缺省：不动模型
}

export interface FileResult {
  target: string;
  actions: string[];
  warnings: string[];
  errors: string[];
  backup?: string;
}

// 按 Agent 的适配描述算出目标文件；scope=project 时用项目级路径（没有项目级路径的面跳过）。
export function planTargets(o: {
  profile: AgentProfile;
  scope: 'global' | 'project';
  root?: string;
  mcp?: MCPDefinition[];
  model?: string;
}): TargetRequest[] {
  const out: TargetRequest[] = [];
  const at = (file: string): TargetRequest => {
    let r = out.find((x) => x.file === file);
    if (!r) out.push((r = { file }));
    return r;
  };
  const project = o.scope === 'project' && o.root;
  const paths = o.profile.mcpConfigPaths;
  if (o.mcp && paths) at(project ? join(o.root!, paths.project) : paths.user).mcp = o.mcp;
  const mc = o.profile.modelConfig;
  if (o.model !== undefined && mc?.kind === 'file') {
    const file = project ? (mc.path ? join(o.root!, mc.path) : undefined) : mc.filePath;
    if (file) at(file).model = { mc, name: o.model };
  }
  return out;
}

function writerFor(file: string): TargetWriter<any> {
  return file.toLowerCase().endsWith('.toml') ? tomlWriter : jsonWriter;
}

const timestamp = () => new Date().toISOString().replace(/[:.]/g, '-');

function atomicWrite(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp.${process.pid}`;
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}

export function projectFiles(o: {
  requests: TargetRequest[];
  owner: string; // 场景名（写入投影记录）
  lockPath: string;
  dryRun: boolean;
  adopt?: boolean;
}): FileResult[] {
  const results: FileResult[] = [];
  let lock: ProjectionLock | undefined;
  try {
    lock = readProjectionLock(o.lockPath);
  } catch (e) {
    // 记录损坏：在改动任何文件之前报错
    return o.requests.map((r) => ({ target: r.file, actions: [], warnings: [], errors: [e instanceof Error ? e.message : String(e)] }));
  }
  const pre = o.dryRun ? '[dry-run] 将' : '已';
  for (const req of o.requests) {
    const prev = lock?.targets.find((t) => t.file === req.file);
    const managed = prev?.managed ?? [];
    // 没有要写的 MCP、文件上没有受管条目、也没有模型：什么都不做
    if (!req.model && req.mcp && !req.mcp.length && !managed.length) continue;
    const res: FileResult = { target: req.file, actions: [], warnings: [], errors: [] };
    results.push(res);
    const w = writerFor(req.file);
    const loaded = w.load(req.file);
    if (!loaded.ok) {
      res.errors.push(loaded.error);
      continue;
    }
    const s = loaded.state;
    let nextManaged = managed;
    if (req.mcp) {
      const existing = new Set(w.serverNames(s));
      const remove = managed.filter((n) => existing.has(n));
      const add: MCPDefinition[] = [];
      for (const d of req.mcp) {
        if (existing.has(d.name) && !managed.includes(d.name) && !o.adopt) {
          res.warnings.push(`${req.file} 中已有手写的 server ${d.name}，跳过不覆盖（要由本工具接管，加 --adopt）`);
          continue;
        }
        add.push(d);
      }
      w.applyMcp(s, remove, add);
      remove.filter((n) => !add.some((d) => d.name === n)).forEach((n) => res.actions.push(`${pre}移除受管的 server ${n} -> ${req.file}`));
      add.forEach((d) => res.actions.push(`${pre}写入 server ${d.name} -> ${req.file}`));
      nextManaged = add.map((d) => d.name);
    }
    if (req.model) {
      w.applyModel(s, req.model.mc, req.model.name);
      res.actions.push(`${pre}设置模型 ${req.model.name} -> ${req.file}`);
    }
    let text: string;
    try {
      text = w.render(s);
    } catch (e) {
      if (e instanceof ProjectionUnsafe) {
        res.errors.push(e.message);
        continue;
      }
      throw e;
    }
    res.warnings.push(...w.warnings(s));
    if (o.dryRun) continue;
    if (existsSync(req.file)) {
      const bak = `${req.file}.bak.${timestamp()}`;
      copyFileSync(req.file, bak);
      res.backup = bak;
      res.actions.push(`已备份 ${req.file} -> ${bak}`);
    }
    atomicWrite(req.file, text);
    // 备份链（I-003 方案 A，按文件）：同一场景连续投影同一文件时保留最早的备份
    const backup = res.backup ? (prev?.scene === o.owner && prev.backup ? prev.backup : res.backup) : undefined;
    const t: ProjectionTarget = {
      file: req.file,
      mcp: Boolean(prev?.mcp) || Boolean(req.mcp),
      modelSide: Boolean(prev?.modelSide) || Boolean(req.model),
      managed: nextManaged,
      mcpDigest: req.mcp ? w.mcpDigest(s, nextManaged) : prev?.mcpDigest,
      model: req.model ? req.model.name : prev?.model,
      modelDigest: req.model ? w.modelDigest(s, req.model.mc, req.model.name) : prev?.modelDigest,
      backup,
      scene: o.owner,
    };
    lock = { ...lock, harness: o.owner, targets: [t, ...(lock?.targets ?? []).filter((x) => x.file !== req.file)] };
    writeProjectionLock(lock, o.lockPath);
  }
  return results;
}

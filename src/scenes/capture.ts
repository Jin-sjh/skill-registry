// scene capture 的纯计算部分（scene-model design D9，任务 6.1）：从 Agent 文件读出 MCP 与模型、按预设反推档位、并入定义库。
import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'smol-toml';
import type { ModelConfig } from '../adapters/schema.js';
import { mcpContent } from './migrate.js';
import { presetOf } from './tiers.js';
import { TIERS } from './workbench.js';
import type { McpLibraryDef, Tier } from './workbench.js';

const isObj = (v: unknown): v is Record<string, any> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const strMap = (v: unknown): Record<string, string> | undefined =>
  isObj(v) && Object.keys(v).length ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x)])) : undefined;

function readDoc(file: string): Record<string, any> | undefined {
  if (!existsSync(file)) return undefined;
  const text = readFileSync(file, 'utf8').replace(/^﻿/, '');
  const doc = file.toLowerCase().endsWith('.toml') ? parse(text) : JSON.parse(text);
  if (!isObj(doc)) throw new Error('不是对象');
  return doc;
}

// Agent 文件里的一个 server 条目 → 定义（库内名先等于投影键）。有 url 的算 remote。
function defOf(key: string, e: Record<string, any>, toml: boolean): McpLibraryDef {
  const d: McpLibraryDef = typeof e.url === 'string' ? { name: key, type: 'remote', url: e.url } : { name: key, type: 'stdio', command: String(e.command ?? '') };
  if (d.type === 'remote') {
    const h = strMap(toml ? e.http_headers : e.headers);
    if (h) d.headers = h;
  } else {
    if (Array.isArray(e.args) && e.args.length) d.args = e.args.map(String);
    const env = strMap(e.env);
    if (env) d.env = env;
  }
  if (!toml && typeof e.description === 'string') d.description = e.description;
  return d;
}

export type Readout<T> = { ok: true; value: T } | { ok: false; file: string; reason: string };

const reasonOf = (e: unknown): string => (e instanceof Error ? e.message.split('\n')[0] : String(e));

export function serversOf(file: string): Readout<McpLibraryDef[]> {
  try {
    const doc = readDoc(file);
    const toml = file.toLowerCase().endsWith('.toml');
    const sv = doc?.[toml ? 'mcp_servers' : 'mcpServers'];
    return { ok: true, value: isObj(sv) ? Object.entries(sv).filter(([, e]) => isObj(e)).map(([k, e]) => defOf(k, e, toml)) : [] };
  } catch (e) {
    return { ok: false, file, reason: reasonOf(e) };
  }
}

export function modelOf(mc: ModelConfig | undefined): Readout<string | undefined> {
  const file = mc?.filePath;
  if (!mc || mc.kind !== 'file' || !file) return { ok: true, value: undefined };
  try {
    const doc = readDoc(file);
    if (!doc) return { ok: true, value: undefined };
    if (mc.shape === 'codebuddy-models') {
      const a = doc.availableModels;
      return { ok: true, value: Array.isArray(a) && a.length ? String(a[0]) : undefined };
    }
    const v = doc[mc.field ?? 'model'];
    return { ok: true, value: typeof v === 'string' && v ? v : undefined };
  } catch (e) {
    return { ok: false, file, reason: reasonOf(e) };
  }
}

// 预设中对应该模型名的档位，按 TIERS 的顺序取第一个（claude 预设里 haiku 同时是 lite 与 fast，取 lite）。
export function reverseTier(model: string, preset: string, userPresets: Record<string, Partial<Record<Tier, string>>>): Tier | undefined {
  const p = presetOf(preset, userPresets);
  return TIERS.find((t) => p[t] === model);
}

export interface CapturedMcp {
  name: string; // 库内名
  server: string; // 投影键
  action: 'added' | 'reused' | 'renamed';
}

// 并入定义库（修改 lib）：不在库里的加入；同名同内容复用；同名不同内容改库名为 <名>@<agent>，保留 server_name（与迁移第 6 步相同）。
export function mergeIntoLibrary(lib: Record<string, McpLibraryDef>, defs: McpLibraryDef[], agent: string): CapturedMcp[] {
  return defs.map((def) => {
    const key = def.name;
    const cur = lib[key];
    if (!cur) {
      lib[key] = def;
      return { name: key, server: key, action: 'added' as const };
    }
    if (mcpContent(cur) === mcpContent(def)) return { name: key, server: cur.server_name ?? key, action: 'reused' as const };
    let alias = `${key}@${agent}`;
    for (let i = 2; lib[alias] && mcpContent(lib[alias]) !== mcpContent(def); i++) alias = `${key}@${agent}-${i}`;
    const existed = Boolean(lib[alias]);
    if (!existed) lib[alias] = { ...def, name: alias, server_name: key };
    return { name: alias, server: key, action: existed ? ('reused' as const) : ('renamed' as const) };
  });
}

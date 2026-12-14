// 场景的可移植文件（scene-model design D9，任务 6.2、6.3）：TOML，format = "skills-scene/1"。
// 导出：技能写名字、范围（场景条目带 @范围 时）、解析到的版本与来源；MCP 定义写出但 env、headers 的值清空；
// args 与 url 查询串里的疑似密钥默认替换为 <redacted>；模型只写档位；不含任何 Agent 的覆盖与项目信息。
import { parse } from 'smol-toml';
import type { SourceRecord } from '../registry/sources.js';
import { mcpContent } from './migrate.js';
import { tomlArray, tomlHeader, tomlInline, tomlKey, tomlString } from './toml.js';
import { isTier, TIERS } from './workbench.js';
import type { McpLibraryDef, SceneDef, Tier } from './workbench.js';

export const PORTABLE_FORMAT = 'skills-scene/1';
export const REDACTED = '<redacted>';

export interface PortableSkill {
  name: string;
  range?: string; // 场景条目为 名@范围 时
  version?: string; // 导出方注册表里解析到的版本
  source: Pick<SourceRecord, 'kind' | 'location' | 'ref' | 'subpath'> | 'unknown';
}

export interface Redaction {
  mcp: string;
  field: 'args' | 'url';
  item: string; // 参数前缀（如 --api-key=）或查询参数名
}

const SECRET_WORD = /(key|token|secret|password)/i;
const SECRET_ARG = /^(--?[^=\s]*(?:key|token|secret|password)[^=\s]*=)(.+)$/i;

// 定义的可移植形式：env、headers 的值清空；allowSecrets 为假时 args 与 url 中的疑似密钥替换为 <redacted>。
export function portableDef(def: McpLibraryDef, allowSecrets: boolean, found: Redaction[] = []): McpLibraryDef {
  const out: McpLibraryDef = structuredClone(def);
  const clear = (m?: Record<string, string>) => (m ? Object.fromEntries(Object.keys(m).map((k) => [k, ''])) : undefined);
  if (out.env) out.env = clear(out.env);
  if (out.headers) out.headers = clear(out.headers);
  if (out.args) {
    out.args = out.args.map((a) => {
      const m = SECRET_ARG.exec(a);
      if (!m || m[2] === REDACTED) return a;
      found.push({ mcp: def.name, field: 'args', item: m[1] });
      return allowSecrets ? a : m[1] + REDACTED;
    });
  }
  if (out.url) {
    out.url = out.url.replace(/([?&])([^=&#]+)=([^&#]*)/g, (all, sep: string, k: string, v: string) => {
      if (!SECRET_WORD.test(k) || !v || v === REDACTED) return all;
      found.push({ mcp: def.name, field: 'url', item: k });
      return allowSecrets ? all : `${sep}${k}=${REDACTED}`;
    });
  }
  return out;
}

const DEF_KEYS = ['server_name', 'type', 'command', 'args', 'env', 'url', 'headers', 'description'] as const;

export function renderPortable(o: { name: string; scene: SceneDef; skills: PortableSkill[]; mcp: McpLibraryDef[] }): string {
  const lines = [`format = ${tomlString(PORTABLE_FORMAT)}`, `name = ${tomlString(o.name)}`, ''];
  if (o.scene.model?.tier) lines.push(tomlHeader(['model']), `tier = ${tomlString(o.scene.model.tier)}`, '');
  for (const s of o.skills) {
    lines.push(tomlHeader(['skills'], true), `name = ${tomlString(s.name)}`);
    if (s.range !== undefined) lines.push(`range = ${tomlString(s.range)}`);
    if (s.version !== undefined) lines.push(`version = ${tomlString(s.version)}`);
    if (s.source === 'unknown') lines.push('source = "unknown"');
    else {
      const src: Record<string, string> = { kind: s.source.kind, location: s.source.location };
      if (s.source.ref !== undefined) src.ref = s.source.ref;
      src.subpath = s.source.subpath;
      lines.push(`source = ${tomlInline(src)}`);
    }
    lines.push('');
  }
  for (const d of o.mcp) {
    lines.push(tomlHeader(['mcp', d.name]));
    for (const k of DEF_KEYS) {
      const v = (d as unknown as Record<string, unknown>)[k];
      if (v === undefined) continue;
      if (typeof v === 'string') lines.push(`${tomlKey(k)} = ${tomlString(v)}`);
      else if (Array.isArray(v)) lines.push(`${tomlKey(k)} = ${tomlArray(v as string[])}`);
      else lines.push(`${tomlKey(k)} = ${tomlInline(v as Record<string, string>)}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

// ---- 导入（任务 6.3）----

export interface PortableScene {
  name: string;
  skills: PortableSkill[];
  mcp: McpLibraryDef[]; // name 为导出方的库内名
  tier?: Tier;
}

const isObj = (v: unknown): v is Record<string, any> => Boolean(v) && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);
const str = (v: unknown): v is string => typeof v === 'string';
const strMap = (v: unknown): v is Record<string, string> => isObj(v) && Object.values(v).every(str);

export function parsePortable(text: string): { ok: true; scene: PortableScene } | { ok: false; reason: string } {
  let doc: Record<string, any>;
  try {
    doc = parse(text.replace(/^\uFEFF/, '')) as Record<string, any>;
  } catch (e) {
    return { ok: false, reason: `不是合法的 TOML（${e instanceof Error ? e.message.split('\n')[0] : String(e)}）` };
  }
  if (doc.format !== PORTABLE_FORMAT) return { ok: false, reason: `format 应为 "${PORTABLE_FORMAT}"，实际为 ${JSON.stringify(doc.format ?? null)}` };
  if (!str(doc.name) || !doc.name) return { ok: false, reason: '缺少场景名 name' };
  const skills: PortableSkill[] = [];
  if (doc.skills !== undefined && !Array.isArray(doc.skills)) return { ok: false, reason: 'skills 应为表数组' };
  for (const [i, s] of (doc.skills ?? []).entries()) {
    const bad = (why: string) => ({ ok: false as const, reason: `skills 第 ${i + 1} 条${why}` });
    if (!isObj(s) || !str(s.name) || !s.name) return bad('缺少 name');
    if ((s.range !== undefined && !str(s.range)) || (s.version !== undefined && !str(s.version))) return bad('的 range 或 version 不是字符串');
    const src = s.source;
    if (!(src === 'unknown' || (isObj(src) && str(src.kind) && str(src.location)))) return bad('的 source 应为 "unknown" 或含 kind、location 的表');
    skills.push({
      name: s.name,
      ...(s.range !== undefined ? { range: s.range } : {}),
      ...(s.version !== undefined ? { version: s.version } : {}),
      source: src === 'unknown' ? 'unknown' : { kind: src.kind, location: src.location, ...(str(src.ref) ? { ref: src.ref } : {}), subpath: str(src.subpath) ? src.subpath : '' },
    });
  }
  let tier: Tier | undefined;
  if (doc.model !== undefined) {
    if (!isObj(doc.model) || (doc.model.tier !== undefined && !isTier(String(doc.model.tier)))) return { ok: false, reason: `model.tier 不合法（可选：${TIERS.join(', ')}）` };
    tier = doc.model.tier as Tier | undefined;
  }
  const mcp: McpLibraryDef[] = [];
  if (doc.mcp !== undefined && !isObj(doc.mcp)) return { ok: false, reason: 'mcp 应为表' };
  for (const [name, d] of Object.entries(doc.mcp ?? {})) {
    const bad = (why: string) => ({ ok: false as const, reason: `MCP ${name}${why}` });
    if (!isObj(d)) return bad(' 应为表');
    if (d.type !== 'stdio' && d.type !== 'remote') return bad(' 的 type 应为 stdio 或 remote');
    if (d.type === 'stdio' && !str(d.command)) return bad(' 缺少 command');
    if (d.type === 'remote' && !str(d.url)) return bad(' 缺少 url');
    if (d.args !== undefined && !(Array.isArray(d.args) && d.args.every(str))) return bad(' 的 args 应为字符串数组');
    for (const k of ['env', 'headers'] as const) if (d[k] !== undefined && !strMap(d[k])) return bad(` 的 ${k} 应为字符串表`);
    for (const k of ['server_name', 'description'] as const) if (d[k] !== undefined && !str(d[k])) return bad(` 的 ${k} 应为字符串`);
    const def: McpLibraryDef = { name, type: d.type };
    for (const k of ['server_name', 'command', 'args', 'env', 'url', 'headers', 'description'] as const) if (d[k] !== undefined) (def as any)[k] = d[k];
    mcp.push(def);
  }
  return { ok: true, scene: { name: doc.name, skills, mcp, ...(tier ? { tier } : {}) } };
}

// 导入的定义里需要补填的值：被清空的 env、headers，被替换为 <redacted> 的参数与查询参数。
export function refillItems(def: McpLibraryDef): string[] {
  const items: string[] = [];
  for (const k of ['env', 'headers'] as const) for (const [key, v] of Object.entries(def[k] ?? {})) if (v === '') items.push(`${k} ${key}`);
  for (const a of def.args ?? []) if (a.endsWith('=' + REDACTED)) items.push(`args ${a.slice(0, -REDACTED.length)}`);
  for (const m of (def.url ?? '').matchAll(/[?&]([^=&#]+)=<redacted>/g)) items.push(`url ${m[1]}`);
  return items;
}

// 同名定义是否“内容相同”：导入文件里的值可能已被清空或替换，因此也与本机定义的导出形式比较。
export function sameAsImported(local: McpLibraryDef, imported: McpLibraryDef): boolean {
  const c = mcpContent(imported);
  return c === mcpContent(local) || c === mcpContent(portableDef(local, false)) || c === mcpContent(portableDef(local, true));
}

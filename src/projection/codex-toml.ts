// Codex config.toml 的区段编辑器（scene-model design D8，任务 5.3）。不新增依赖。
//
// 只操作受管内容：表 [mcp_servers.<名>] 及其子表，以及第一个表头之前的顶层 `model = ...`。
// 扫描按“语句”进行：只在语句开头识别表头，值（字符串、多行字符串、跨行数组、内联表）整体跳过，
// 因此多行字符串里以 [ 开头的行不会被当成表头。
// 区段从表头行开始，到该表最后一条键值语句为止：紧贴下一个表头的注释与空行不属于该区段。
// 写入：删除受管区段，在文件末尾追加新表（不带注释），顶层 model 在第一个表头之前替换或插入；沿用换行符与 BOM。
// 校验两层，任一失败就不写入：
//   1. 文本级：新旧文本各自去掉受管区段与顶层 model 语句后逐字节相同（只忽略文件末尾的换行）；
//   2. 语义级：smol-toml 解析新文本成功，非受管键值与旧文本相同，追加的条目与要写的定义一致。
import { parse } from 'smol-toml';
import { tomlArray, tomlInline, tomlKey, tomlString } from '../scenes/toml.js';
import type { MCPDefinition } from '../types.js';

export interface CodexEdit {
  remove: string[]; // 要删除区段的 server 名（该文件的受管名单，加上 --adopt 接管的名字）
  add: MCPDefinition[]; // 要写入的定义（name 即投影键）
  model?: string; // 缺省：不动顶层 model
}

export type CodexEditResult = { ok: true; text: string } | { ok: false; reason: string };

class ScanError extends Error {}

interface Header {
  start: number; // 表头行的起点
  end: number; // 表头行（含换行）之后
  path: string[];
  array: boolean;
  lastStatementEnd: number; // 该表最后一条键值语句（含换行）之后；没有语句时等于 end
}

interface Statement {
  start: number;
  end: number;
  key: string[];
}

interface Scan {
  headers: Header[];
  top: Statement[]; // 第一个表头之前的键值语句
}

const isWs = (c: string | undefined) => c === ' ' || c === '\t';
const isBare = (c: string | undefined) => c !== undefined && /[A-Za-z0-9_-]/.test(c);

function scan(text: string): Scan {
  const headers: Header[] = [];
  const top: Statement[] = [];
  let i = 0;
  const n = text.length;

  const skipWs = () => {
    while (isWs(text[i])) i++;
  };
  // 行尾：可选空白、可选注释、换行（或文件末尾）。返回换行之后的位置。
  const toLineEnd = (): number => {
    skipWs();
    if (text[i] === '#') while (i < n && text[i] !== '\n') i++;
    if (text[i] === '\r' && text[i + 1] === '\n') i++;
    if (i < n && text[i] !== '\n') throw new ScanError(`第 ${lineOf(i)} 行有多余的内容`);
    if (i < n) i++;
    return i;
  };
  const lineOf = (p: number) => text.slice(0, p).split('\n').length;

  const quoted = (): string => {
    const q = text[i];
    const multi = text.startsWith(q.repeat(3), i);
    if (multi) {
      i += 3;
      const close = q.repeat(3);
      while (i < n) {
        if (q === '"' && text[i] === '\\') {
          i += 2;
          continue;
        }
        if (text.startsWith(close, i)) {
          i += 3;
          while (text[i] === q) i++; // 结尾允许多出一两个引号
          return '';
        }
        i++;
      }
      throw new ScanError('多行字符串没有结束');
    }
    i++;
    let out = '';
    while (i < n && text[i] !== q) {
      if (text[i] === '\n') throw new ScanError('字符串没有结束');
      if (q === '"' && text[i] === '\\') {
        const e = text[i + 1];
        const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '"': '"', '\\': '\\' };
        if (e === 'u' || e === 'U') {
          const len = e === 'u' ? 4 : 8;
          out += String.fromCodePoint(parseInt(text.slice(i + 2, i + 2 + len), 16));
          i += 2 + len;
        } else {
          out += map[e] ?? e;
          i += 2;
        }
        continue;
      }
      out += text[i++];
    }
    if (i >= n) throw new ScanError('字符串没有结束');
    i++;
    return out;
  };

  const key = (): string[] => {
    const parts: string[] = [];
    for (;;) {
      skipWs();
      if (text[i] === '"' || text[i] === "'") parts.push(quoted());
      else if (isBare(text[i])) {
        const s = i;
        while (isBare(text[i])) i++;
        parts.push(text.slice(s, i));
      } else throw new ScanError(`第 ${lineOf(i)} 行的键无法识别`);
      skipWs();
      if (text[i] !== '.') return parts;
      i++;
    }
  };

  // 跳过一个值（可跨行：多行字符串、数组）
  const value = (): void => {
    skipWs();
    const c = text[i];
    if (c === '"' || c === "'") {
      quoted();
      return;
    }
    if (c === '[') {
      i++;
      for (;;) {
        // 数组内可以有空白、换行、注释
        while (i < n && (isWs(text[i]) || text[i] === '\n' || text[i] === '\r' || text[i] === '#')) {
          if (text[i] === '#') while (i < n && text[i] !== '\n') i++;
          else i++;
        }
        if (text[i] === ']') {
          i++;
          return;
        }
        if (i >= n) throw new ScanError('数组没有结束');
        value();
        while (i < n && (isWs(text[i]) || text[i] === '\n' || text[i] === '\r' || text[i] === '#')) {
          if (text[i] === '#') while (i < n && text[i] !== '\n') i++;
          else i++;
        }
        if (text[i] === ',') i++;
      }
    }
    if (c === '{') {
      i++;
      skipWs();
      if (text[i] === '}') {
        i++;
        return;
      }
      for (;;) {
        key();
        skipWs();
        if (text[i] !== '=') throw new ScanError('内联表缺少 =');
        i++;
        value();
        skipWs();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === '}') {
          i++;
          return;
        }
        throw new ScanError('内联表没有结束');
      }
    }
    // 其余标量：数字、布尔、日期时间（日期与时间之间可以有一个空格）
    const s = i;
    while (i < n && !/[\s#,\]}]/.test(text[i])) i++;
    if (text[i] === ' ' && /^\d{4}-\d{2}-\d{2}$/.test(text.slice(s, i)) && /\d/.test(text[i + 1] ?? '')) {
      i++;
      while (i < n && !/[\s#,\]}]/.test(text[i])) i++;
    }
    if (i === s) throw new ScanError(`第 ${lineOf(i)} 行缺少值`);
  };

  while (i < n) {
    const lineStart = i;
    skipWs();
    const c = text[i];
    if (c === undefined) break;
    if (c === '\n' || c === '\r' || c === '#') {
      toLineEnd();
      continue;
    }
    if (c === '[') {
      const array = text[i + 1] === '[';
      i += array ? 2 : 1;
      const path = key();
      skipWs();
      if (text[i] !== ']' || (array && text[i + 1] !== ']')) throw new ScanError(`第 ${lineOf(i)} 行的表头没有结束`);
      i += array ? 2 : 1;
      const end = toLineEnd();
      headers.push({ start: lineStart, end, path, array, lastStatementEnd: end });
      continue;
    }
    const k = key();
    skipWs();
    if (text[i] !== '=') throw new ScanError(`第 ${lineOf(i)} 行缺少 =`);
    i++;
    value();
    const end = toLineEnd();
    const h = headers[headers.length - 1];
    if (h) h.lastStatementEnd = end;
    else top.push({ start: lineStart, end, key: k });
  }
  return { headers, top };
}

function splitBom(text: string): { bom: string; body: string } {
  return text.startsWith('﻿') ? { bom: '﻿', body: text.slice(1) } : { bom: '', body: text };
}

const isServerTable = (h: Header, names: Set<string>) => !h.array && h.path[0] === 'mcp_servers' && h.path.length >= 2 && names.has(h.path[1]);

function removeRanges(text: string, ranges: Array<[number, number]>): string {
  let out = '';
  let at = 0;
  for (const [s, e] of [...ranges].sort((a, b) => a[0] - b[0])) {
    out += text.slice(at, s);
    at = Math.max(at, e);
  }
  return out + text.slice(at);
}

function stripSections(body: string, names: string[]): string {
  const set = new Set(names);
  return removeRanges(
    body,
    scan(body)
      .headers.filter((h) => isServerTable(h, set))
      .map((h) => [h.start, h.lastStatementEnd] as [number, number]),
  );
}

const modelStatement = (s: Scan) => s.top.find((st) => st.key.length === 1 && st.key[0] === 'model');

function stripModel(body: string): string {
  const st = modelStatement(scan(body));
  return st ? body.slice(0, st.start) + body.slice(st.end) : body;
}

// Codex 的字段映射：stdio → command、args、env；remote → url、http_headers；description 不写
export function codexEntry(d: MCPDefinition): Record<string, unknown> {
  if (d.type === 'remote') {
    const e: Record<string, unknown> = {};
    if (d.url) e.url = d.url;
    if (d.headers && Object.keys(d.headers).length) e.http_headers = d.headers;
    return e;
  }
  const e: Record<string, unknown> = { command: d.command ?? '' };
  if (d.args?.length) e.args = d.args;
  if (d.env && Object.keys(d.env).length) e.env = d.env;
  return e;
}

function renderTable(d: MCPDefinition, eol: string): string {
  const lines = [`[mcp_servers.${tomlKey(d.name)}]`];
  for (const [k, v] of Object.entries(codexEntry(d))) {
    if (typeof v === 'string') lines.push(`${k} = ${tomlString(v)}`);
    else if (Array.isArray(v)) lines.push(`${k} = ${tomlArray(v as string[])}`);
    else lines.push(`${k} = ${tomlInline(v as Record<string, string>)}`);
  }
  return lines.join(eol) + eol;
}

function canonical(v: unknown): string {
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

function withoutServers(doc: Record<string, any>, names: string[]): Record<string, any> {
  const copy: Record<string, any> = { ...doc };
  if (copy.mcp_servers && typeof copy.mcp_servers === 'object' && !Array.isArray(copy.mcp_servers)) {
    const servers = { ...copy.mcp_servers };
    for (const n of names) delete servers[n];
    if (Object.keys(servers).length) copy.mcp_servers = servers;
    else delete copy.mcp_servers;
  }
  return copy;
}

const trimEnd = (s: string) => s.replace(/(\r?\n)+$/, '');

export function verifyTextual(oldText: string, newText: string, edit: CodexEdit): boolean {
  try {
    const o = splitBom(oldText);
    const n = splitBom(newText);
    if (o.bom !== n.bom) return false;
    const a = stripModel(stripSections(o.body, edit.remove));
    const b = stripModel(stripSections(n.body, edit.add.map((d) => d.name)));
    return trimEnd(a) === trimEnd(b);
  } catch {
    return false;
  }
}

export function verifySemantic(oldText: string, newText: string, edit: CodexEdit): boolean {
  try {
    const o = withoutServers(parse(splitBom(oldText).body) as Record<string, any>, edit.remove);
    const nDoc = parse(splitBom(newText).body) as Record<string, any>;
    for (const d of edit.add) if (canonical(nDoc.mcp_servers?.[d.name]) !== canonical(codexEntry(d))) return false;
    const n = withoutServers(nDoc, edit.add.map((d) => d.name));
    if (edit.model !== undefined) {
      if (n.model !== edit.model) return false;
      delete o.model;
      delete n.model;
    }
    return canonical(o) === canonical(n);
  } catch {
    return false;
  }
}

const unsafe = (reason: string): CodexEditResult => ({ ok: false, reason });
const STANDARD_HINT = '请改成标准表写法 [mcp_servers.<名>] 后重试';

export function editCodexToml(text: string, edit: CodexEdit): CodexEditResult {
  const { bom, body } = splitBom(text);
  const eol = body.includes('\r\n') ? '\r\n' : '\n';
  let doc: Record<string, any>;
  try {
    doc = parse(body) as Record<string, any>;
  } catch (e) {
    return unsafe(`现有文件无法解析（${e instanceof Error ? e.message.split('\n')[0] : String(e)}），不写入`);
  }
  let s: Scan;
  try {
    s = scan(body);
  } catch (e) {
    return unsafe(`无法安全定位受管内容（${e instanceof Error ? e.message : String(e)}），不写入`);
  }
  if (s.headers.some((h) => h.array && h.path[0] === 'mcp_servers')) return unsafe(`mcp_servers 用了数组表 [[...]]，${STANDARD_HINT}`);
  const names = new Set([...edit.remove, ...edit.add.map((d) => d.name)]);
  const withHeader = new Set(s.headers.filter((h) => isServerTable(h, names)).map((h) => h.path[1]));
  for (const name of names) {
    if (doc.mcp_servers?.[name] !== undefined && !withHeader.has(name)) {
      return unsafe(`server ${name} 用内联表或点号键定义，${STANDARD_HINT}`);
    }
  }

  // 受管表整张会被替换或删除：用户在里面加了本工具不生成的键或子表（startup_timeout_sec、cwd、[mcp_servers.x.tools.y] 等）时拒绝，避免静默丢失
  const GENERATED = new Set(['command', 'args', 'env', 'url', 'http_headers']);
  for (const name of names) {
    const entry = doc.mcp_servers?.[name];
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const extra = Object.keys(entry).filter((k) => !GENERATED.has(k));
      if (extra.length) return unsafe(`server ${name} 里有本工具不管理的设置（${extra.join('、')}），改写会丢掉它们；先把这些设置移走，或让该 server 不再受管`);
    }
  }

  // 1) 删除受管区段
  let base = removeRanges(
    body,
    s.headers.filter((h) => isServerTable(h, new Set(edit.remove))).map((h) => [h.start, h.lastStatementEnd] as [number, number]),
  );
  // 2) 顶层 model：第一个表头之前替换或插入
  if (edit.model !== undefined) {
    const line = `model = ${tomlString(edit.model)}`;
    const bs = scan(base);
    const st = modelStatement(bs);
    if (st) {
      const hadEol = base.slice(st.start, st.end).endsWith('\n');
      base = base.slice(0, st.start) + line + (hadEol ? eol : '') + base.slice(st.end);
    } else {
      const last = bs.top[bs.top.length - 1];
      const at = last ? last.end : 0;
      const needEol = at > 0 && !base.slice(0, at).endsWith('\n');
      base = base.slice(0, at) + (needEol ? eol : '') + line + eol + base.slice(at);
    }
  }
  // 3) 在文件末尾追加新表
  let out = base;
  if (edit.add.length) {
    if (out.length && !out.endsWith('\n')) out += eol;
    if (out.length) out += eol;
    out += edit.add.map((d) => renderTable(d, eol)).join(eol);
  }
  out = bom + out;
  if (!verifyTextual(text, out, edit)) return unsafe('文本级校验失败：受管内容以外的字节会被改动，不写入');
  if (!verifySemantic(text, out, edit)) return unsafe('语义级校验失败：写入后非受管的设置会改变，不写入');
  return { ok: true, text: out };
}

// mcp_servers 下的全部名字（含内联与点号写法）。无法解析时返回空。
export function codexServerNames(text: string): string[] {
  try {
    const doc = parse(splitBom(text).body) as Record<string, any>;
    const sv = doc.mcp_servers;
    return sv && typeof sv === 'object' && !Array.isArray(sv) ? Object.keys(sv) : [];
  } catch {
    return [];
  }
}

// 顶层键（5.4 用于 profile 告警）。无法解析时返回空对象。
export function codexTopLevel(text: string): Record<string, unknown> {
  try {
    return parse(splitBom(text).body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

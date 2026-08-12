// 极简 YAML frontmatter 解析器：覆盖本工具所需的 flat key:value、
// 布尔、数字、数组。不处理嵌套与多行（技能 frontmatter 均为 flat）。
export interface Frontmatter {
  [k: string]: unknown;
}

export function parseFrontmatter(md: string): Frontmatter {
  const m = md.match(/^---\s*\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const out: Frontmatter = {};
  for (const raw of m[1].split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (key) out[key] = parseValue(val);
  }
  return out;
}

function parseValue(v: string): unknown {
  if (v === '') return true;
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (v.startsWith('[')) {
    const end = v.lastIndexOf(']');
    const inner = end >= 0 ? v.slice(1, end).trim() : '';
    if (!inner) return [];
    return inner.split(',').map((s) => parseScalar(s.trim()));
  }
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (
    (v.startsWith('"') && v.endsWith('"')) ||
    (v.startsWith("'") && v.endsWith("'"))
  ) {
    return v.slice(1, -1);
  }
  return v;
}

function parseScalar(s: string): unknown {
  if (s.startsWith('"') && s.endsWith('"')) return s.slice(1, -1);
  if (s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1);
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
}

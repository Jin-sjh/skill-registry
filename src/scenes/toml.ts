// TOML 输出与转义（I-002）。本项目所有手写拼接的 TOML 都经这几个函数：
// 字符串值转义反斜杠、双引号与全部控制字符；键名只有符合裸键规则时才不加引号。
// 对只含普通字符的名字与值，输出与改动前的手写拼接逐字节相同（`[scenes.work]`、`"demo-alpha"`、`{ A = "b" }`）。

const ESCAPES: Record<string, string> = { '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\b': '\\b', '\f': '\\f' };

export function tomlString(value: string): string {
  const body = value.replace(/[\\"\u0000-\u001f\u007f]/g, (c) => ESCAPES[c] ?? '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  return `"${body}"`;
}

const BARE_KEY = /^[A-Za-z0-9_-]+$/;

export function tomlKey(key: string): string {
  return BARE_KEY.test(key) ? key : tomlString(key);
}

export function tomlArray(items: readonly string[]): string {
  return `[${items.map(tomlString).join(', ')}]`;
}

export function tomlInline(map: Record<string, string>): string {
  const parts = Object.entries(map).map(([k, v]) => `${tomlKey(k)} = ${tomlString(v)}`);
  return `{ ${parts.join(', ')} }`;
}

export function tomlHeader(path: readonly string[], arrayOfTables = false): string {
  const inner = path.map(tomlKey).join('.');
  return arrayOfTables ? `[[${inner}]]` : `[${inner}]`;
}

// 任意 TOML 值的内联写法（用于原样写回预留面）：字符串、数字、布尔、数组、表（写成内联表）。
export function tomlValue(value: unknown): string {
  if (typeof value === 'string') return tomlString(value);
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return `[${value.map(tomlValue).join(', ')}]`;
  if (value && typeof value === 'object') {
    const parts = Object.entries(value as Record<string, unknown>).map(([k, v]) => `${tomlKey(k)} = ${tomlValue(v)}`);
    return parts.length ? `{ ${parts.join(', ')} }` : '{}';
  }
  throw new Error(`无法写成 TOML 的值: ${String(value)}`);
}

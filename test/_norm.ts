// C0 特征测试共用：把临时目录与时间戳归一化，使快照与机器、平台无关。
const toSlash = (s: string): string => s.split('\\').join('/');

export function normalizer(roots: Record<string, string>): (s: string) => string {
  return (s) => {
    let out = toSlash(s);
    for (const [label, root] of Object.entries(roots)) {
      out = out.split(toSlash(root)).join(label);
    }
    return out.replace(/\.bak\.[0-9T:.-]+Z/g, '.bak.<ts>').replace(/\.tmp\.\d+/g, '.tmp.<pid>');
  };
}

export function normalizeDeep<T>(value: T, norm: (s: string) => string): T {
  return JSON.parse(JSON.stringify(value), (_k, v) => (typeof v === 'string' ? norm(v) : v)) as T;
}

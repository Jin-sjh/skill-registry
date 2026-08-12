// 极简 semver 子集：支持 `*`、`1`、`1.2`、`1.2.3`、`^1.2`、`~1.2`
export function parseVer(v: string): [number, number, number] {
  const parts = String(v).split('.').map((n) => parseInt(n, 10) || 0);
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

export function cmpVer(a: string, b: string): number {
  const [a1, a2, a3] = parseVer(a);
  const [b1, b2, b3] = parseVer(b);
  return a1 - b1 || a2 - b2 || a3 - b3;
}

export function satisfies(version: string, range: string): boolean {
  if (range === '*' || range === '' || range === 'latest') return true;
  const [v1, v2, v3] = parseVer(version);
  const hasOp = /[\^~><]/.test(range);
  if (!hasOp) {
    const [r1, r2, r3] = parseVer(range);
    return v1 === r1 && v2 === r2 && v3 === r3;
  }
  if (range.startsWith('^')) {
    const [r1] = parseVer(range.slice(1));
    return v1 === r1; // 主版本一致
  }
  if (range.startsWith('~')) {
    const [r1, r2] = parseVer(range.slice(1));
    return v1 === r1 && v2 === r2; // 主+次一致
  }
  return true;
}

// 解析 "name@range" 或 "name"
export function parseDep(dep: string): { name: string; range: string } {
  const i = dep.lastIndexOf('@');
  if (i <= 0) return { name: dep, range: '*' };
  return { name: dep.slice(0, i), range: dep.slice(i + 1) };
}

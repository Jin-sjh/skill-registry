// 静态守卫（agent-adapter-sdk 任务 4.5，C3 起）：
// - src/service/* 与 src/sdk/* 不得 import 兼容层、agent.ts、profiles.ts（这些会在加载时按进程参数固定 Agent），
//   也不得经由传递依赖引入它们；
// - 这两层不得读 process.cwd()、不得直接输出文字（console.*）。
// C4 起收紧到入口与桌面端（任务 5.5），C6 零例外（任务 7.4）。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const FORBIDDEN = ['legacy/compat.ts', 'agent.ts', 'profiles.ts'];
const LAYERS = ['service', 'sdk'];

// 去掉注释后再扫描，避免说明文字里的 process.cwd() 等被误判
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

function importsOf(text: string): string[] {
  const out: string[] = [];
  const re = /(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(stripComments(text)))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

const rel = (abs: string) => abs.slice(SRC.length + 1).split('\\').join('/');

function resolveLocal(from: string, spec: string): string | undefined {
  if (!spec.startsWith('.')) return undefined;
  const ts = resolve(dirname(from), spec).replace(/\.js$/, '.ts');
  return existsSync(ts) ? ts : undefined;
}

// 传递闭包；sources 可覆盖某些文件的内容（用于验证守卫本身会失败）
function closureOf(entry: string, sources: Record<string, string> = {}): Map<string, string[]> {
  const seen = new Map<string, string[]>(); // 文件 -> 引入链
  const queue: Array<[string, string[]]> = [[entry, [rel(entry)]]];
  while (queue.length) {
    const [file, chain] = queue.shift()!;
    if (seen.has(file)) continue;
    seen.set(file, chain);
    const text = sources[rel(file)] ?? readFileSync(file, 'utf8');
    for (const spec of importsOf(text)) {
      const dep = resolveLocal(file, spec);
      if (dep && !seen.has(dep)) queue.push([dep, [...chain, rel(dep)]]);
    }
  }
  return seen;
}

function layerFiles(): string[] {
  return LAYERS.flatMap((d) => readdirSync(join(SRC, d)).filter((f) => f.endsWith('.ts')).map((f) => join(SRC, d, f)));
}

function violations(sources: Record<string, string> = {}): string[] {
  const out: string[] = [];
  for (const file of layerFiles()) {
    for (const [dep, chain] of closureOf(file, sources)) {
      if (FORBIDDEN.includes(rel(dep))) out.push(chain.join(' -> '));
    }
  }
  return [...new Set(out)];
}

describe('静态守卫：服务层与 SDK 层', () => {
  it('不直接或间接 import 兼容层、agent.ts、profiles.ts', () => {
    expect(violations()).toEqual([]);
  });

  it('守卫本身有效：加一条违规 import 就会报出', () => {
    const file = 'service/mcp.ts';
    const text = readFileSync(join(SRC, file), 'utf8') + "\nimport { CONFIG_PATH } from '../legacy/compat.js';\n";
    expect(violations({ [file]: text })).toContain('service/mcp.ts -> legacy/compat.ts');
    // 经由传递依赖引入也会报出
    const ctxFile = 'service/context.ts';
    const viaProfiles = readFileSync(join(SRC, ctxFile), 'utf8') + "\nimport { allProfiles } from '../profiles.js';\n";
    expect(violations({ [ctxFile]: viaProfiles }).some((v) => v.endsWith('service/context.ts -> profiles.ts'))).toBe(true);
  });

  it('不读 process.cwd()、不直接输出文字', () => {
    const bad: string[] = [];
    for (const file of layerFiles()) {
      const code = stripComments(readFileSync(file, 'utf8'));
      if (/process\.cwd\s*\(/.test(code)) bad.push(`${rel(file)}: process.cwd()`);
      if (/\bconsole\.\w+\s*\(/.test(code)) bad.push(`${rel(file)}: console`);
    }
    expect(bad).toEqual([]);
  });
});

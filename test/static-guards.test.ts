// 静态守卫（agent-adapter-sdk 任务 4.5，C3 起）：
// - src/service/* 与 src/sdk/* 不得 import 兼容层、agent.ts、profiles.ts（这些会在加载时按进程参数固定 Agent），
//   也不得经由传递依赖引入它们；
// - 这两层不得读 process.cwd()、不得直接输出文字（console.*）。
// C4 起（任务 5.5）：
// - 命令行（src/index.ts、src/cli/*）与桌面端接口（src/electron/api.ts）的直接 import 只能来自 SDK 入口、
//   默认 Agent 叶子模块、命令行内部的渲染层、纯类型的 types.ts 与 Node 内置模块；
// - 运行期入口（index.ts、electron/main.ts、electron/api.ts）的传递闭包不含兼容层与 agent.ts。
// C6 零例外（任务 7.4）。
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

// ---- C4 起：入口只经 SDK ----

const ENTRY_FILES = (): string[] => [
  join(SRC, 'index.ts'),
  join(SRC, 'electron', 'api.ts'),
  ...readdirSync(join(SRC, 'cli')).filter((f) => f.endsWith('.ts')).map((f) => join(SRC, 'cli', f)),
  ...readdirSync(join(SRC, 'cli', 'render')).filter((f) => f.endsWith('.ts')).map((f) => join(SRC, 'cli', 'render', f)),
];
const ALLOWED_DEPS = ['sdk/index.ts', 'agents/resolve.ts', 'types.ts'];

function entryViolations(sources: Record<string, string> = {}): string[] {
  const bad: string[] = [];
  for (const file of ENTRY_FILES()) {
    const text = sources[rel(file)] ?? readFileSync(file, 'utf8');
    for (const spec of importsOf(text)) {
      if (spec.startsWith('node:')) continue;
      const dep = resolveLocal(file, spec);
      const r = dep ? rel(dep) : spec;
      if (ALLOWED_DEPS.includes(r) || r.startsWith('cli/')) continue;
      bad.push(`${rel(file)} -> ${r}`);
    }
  }
  return bad;
}

describe('静态守卫：命令行与桌面端接口（C4 起）', () => {
  it('直接 import 只来自 SDK 入口、默认 Agent 叶子模块、命令行渲染层、types.ts 与 Node 内置', () => {
    expect(entryViolations()).toEqual([]);
  });

  it('守卫本身有效：入口直接 import 底层模块会报出', () => {
    const file = 'electron/api.ts';
    const text = readFileSync(join(SRC, file), 'utf8') + "\nimport { materialize } from '../materialize.js';\n";
    expect(entryViolations({ [file]: text })).toEqual(['electron/api.ts -> materialize.ts']);
  });

  it('运行期入口的传递闭包不含兼容层与 agent.ts', () => {
    const bad: string[] = [];
    for (const entry of ['index.ts', 'electron/main.ts', 'electron/api.ts']) {
      for (const [dep, chain] of closureOf(join(SRC, entry))) {
        if (['legacy/compat.ts', 'agent.ts'].includes(rel(dep))) bad.push(chain.join(' -> '));
      }
    }
    expect(bad).toEqual([]);
  });

  it('只有测试引用兼容层：src 下除兼容层自身外没有文件 import 它', () => {
    const users: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (p.endsWith('.ts') && rel(p) !== 'legacy/compat.ts') {
          for (const spec of importsOf(readFileSync(p, 'utf8'))) {
            if (rel(resolveLocal(p, spec) ?? '') === 'legacy/compat.ts') users.push(rel(p));
          }
        }
      }
    };
    walk(SRC);
    expect(users).toEqual([]);
  });
});

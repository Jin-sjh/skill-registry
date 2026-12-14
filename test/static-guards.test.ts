// 静态守卫（agent-adapter-sdk 任务 4.5，C3 起）：
// - src/service/* 与 src/sdk/* 不得 import 兼容层、agent.ts、profiles.ts（这些会在加载时按进程参数固定 Agent），
//   也不得经由传递依赖引入它们；
// - 这两层不得读 process.cwd()、不得直接输出文字（console.*）。
// C4 起（任务 5.5）：
// - 命令行（src/index.ts、src/cli/*）与桌面端接口（src/electron/api.ts）的直接 import 只能来自 SDK 入口、
//   默认 Agent 叶子模块、命令行内部的渲染层、纯类型的 types.ts 与 Node 内置模块；
// - 运行期入口（index.ts、electron/main.ts、electron/api.ts）的传递闭包不含兼容层与 agent.ts。
// C6（任务 7.1、7.4）：
// - 兼容层、agent.ts、profiles.ts 已删除，src 与 test 都不再引用；
// - 进程全局（process.cwd()、homedir()、process.env、process.argv）只在入口文件读取，
//   以及作为公开函数可选参数的缺省值读取（列表见 PROCESS_GLOBAL_DEFAULTS）；任何文件都不在模块加载时读取。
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
  it('不直接或间接 import 已删除的兼容层、agent.ts、profiles.ts（文件已不存在）', () => {
    for (const f of FORBIDDEN) expect(existsSync(join(SRC, f))).toBe(false);
    expect(violations()).toEqual([]);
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

});

// ---- C6：删除的模块不再被引用；进程全局只在入口与缺省参数处读取 ----

const TEST = resolve(SRC, '..', 'test');
const REMOVED = /(^|\/)(legacy\/compat|agent|profiles)\.js$/;

function walkTs(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== '__snapshots__') walkTs(p, out);
    } else if (/\.(ts|mts|cts)$/.test(p)) out.push(p);
  }
  return out;
}

function removedUsers(sources: Record<string, string> = {}): string[] {
  const users: string[] = [];
  // 本文件的负向检查里有作为字符串出现的 import 语句，跳过自身
  for (const file of [...walkTs(SRC), ...walkTs(TEST)].filter((f) => !f.endsWith('static-guards.test.ts'))) {
    const text = sources[file] ?? readFileSync(file, 'utf8');
    for (const spec of importsOf(text)) if (spec.startsWith('.') && REMOVED.test(spec)) users.push(`${file.slice(SRC.length - 3)} -> ${spec}`);
  }
  return users;
}

// 允许读取进程全局的入口文件
const PROCESS_GLOBAL_ENTRIES = ['index.ts', 'cli/entry.ts', 'electron/main.ts', 'electron/api.ts'];
// 只允许作为可选参数缺省值读取的文件（“opts.x ?? process.env”或“参数 = process.cwd()”）
const PROCESS_GLOBAL_DEFAULTS = ['config.ts', 'sdk/context.ts', 'sdk/index.ts', 'agents/resolve.ts', 'adapters/detect.ts'];
const GLOBAL_READ = /process\.cwd\s*\(|\bhomedir\s*\(|process\.env\b|process\.argv\b/;
const AS_DEFAULT = /(\?\?\s*(\{\s*\.\.\.)?(process\.(env|argv|cwd\(\))|homedir\(\)))|(\w+\s*(:\s*\w+\s*)?=\s*(process\.cwd\(\)|homedir\(\)))/;

function processGlobalViolations(sources: Record<string, string> = {}): string[] {
  const bad: string[] = [];
  for (const file of walkTs(SRC)) {
    const r = rel(file);
    const code = stripComments(sources[r] ?? readFileSync(file, 'utf8'));
    const entry = PROCESS_GLOBAL_ENTRIES.includes(r);
    code.split('\n').forEach((line, n) => {
      if (!GLOBAL_READ.test(line)) return;
      // 模块加载时（顶层语句）读取：只有入口允许
      const topLevel = /^\S/.test(line) && !/^(export\s+)?(async\s+)?function\b/.test(line);
      if (entry) return;
      if (topLevel) bad.push(`${r}:${n + 1} 加载时读取`);
      else if (!(PROCESS_GLOBAL_DEFAULTS.includes(r) && AS_DEFAULT.test(line))) bad.push(`${r}:${n + 1}`);
    });
  }
  return bad;
}

describe('静态守卫：C6 收尾', () => {
  it('src 与 test 都不再 import 已删除的模块', () => {
    expect(removedUsers()).toEqual([]);
  });

  it('守卫本身有效：重新引用已删除模块会报出', () => {
    const f = join(TEST, 'lock.test.ts');
    const text = readFileSync(f, 'utf8') + "\nimport { AGENT_NAME } from '../src/agent.js';\n";
    expect(removedUsers({ [f]: text })).toHaveLength(1);
  });

  it('进程全局只在入口文件读取，其余只作可选参数的缺省值，且没有文件在加载时读取', () => {
    expect(processGlobalViolations()).toEqual([]);
  });

  it('守卫本身有效：服务层读 homedir()、缺省值文件在顶层读 process.env 都会报出', () => {
    const svc = 'service/mcp.ts';
    const a = readFileSync(join(SRC, svc), 'utf8') + '\nexport function f() {\n  return homedir();\n}\n';
    expect(processGlobalViolations({ [svc]: a }).some((v) => v.startsWith('service/mcp.ts:'))).toBe(true);
    const ctx = 'sdk/context.ts';
    const b = readFileSync(join(SRC, ctx), 'utf8') + '\nconst AGENT = process.env.SKILLS_AGENT;\n';
    expect(processGlobalViolations({ [ctx]: b }).some((v) => v.endsWith('加载时读取'))).toBe(true);
  });

  it('运行期入口的传递闭包不含已删除的模块', () => {
    const bad: string[] = [];
    for (const entry of ['index.ts', 'electron/main.ts', 'electron/api.ts']) {
      for (const [dep, chain] of closureOf(join(SRC, entry))) {
        if (FORBIDDEN.includes(rel(dep))) bad.push(chain.join(' -> '));
      }
    }
    expect(bad).toEqual([]);
  });
});

// ---- registry-foundation C4：孤立版本的查询是只读的 ----
describe('静态守卫：孤立版本查询不含删除路径', () => {
  const DESTRUCTIVE = /\b(rmSync|rmdirSync|unlinkSync|renameSync|rm|rmdir|unlink|rename)\s*\(/;
  const entry = join(SRC, 'service', 'orphans.ts');

  it('service/orphans.ts 及它 import 到的全部文件都不调用删除或改名函数', () => {
    const files = [entry, ...closureOf(entry).keys()];
    expect(files.length).toBeGreaterThan(3);
    const bad = files.filter((f) => DESTRUCTIVE.test(stripComments(readFileSync(f, 'utf8')))).map(rel);
    expect(bad).toEqual([]);
  });

  it('守卫本身有效：调用链里出现 rmSync 会报出', () => {
    const lifecycle = join(SRC, 'service', 'lifecycle.ts');
    expect(DESTRUCTIVE.test(stripComments(readFileSync(lifecycle, 'utf8')))).toBe(true);
    const withImport = readFileSync(entry, 'utf8') + "\nimport './lifecycle.js';\n";
    const files = [...closureOf(entry, { [rel(entry)]: withImport }).keys()];
    expect(files.map(rel)).toContain('service/lifecycle.ts');
  });
});

// ---- desktop-ui-v2：界面脚本与模板的约束（CSP 禁止内联样式与内联事件）----

describe('静态守卫：桌面端界面（desktop-ui-v2）', () => {
  const PUBLIC = resolve(SRC, '..', 'public');
  const files = (): string[] => {
    const out: string[] = [join(PUBLIC, 'ui.html')];
    const walk = (d: string): void => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.js')) out.push(p);
      }
    };
    walk(PUBLIC);
    return out;
  };

  it('模板与脚本不写内联 style 属性与内联事件属性', () => {
    const bad: string[] = [];
    for (const f of files()) {
      const text = readFileSync(f, 'utf8');
      if (/\sstyle\s*=\s*["'`]/.test(text)) bad.push(`${f}: style=`);
      if (/\son[a-z]+\s*=\s*["'`]/i.test(text)) bad.push(`${f}: on*=`);
    }
    expect(bad).toEqual([]);
  });

  it('技能库页源码里没有删除孤立版本的动作', () => {
    const f = join(PUBLIC, 'pages', 'library.js');
    if (!existsSync(f)) return;
    expect(readFileSync(f, 'utf8')).not.toMatch(/orphan[^\n]*(delete|remove|prune)|(delete|remove|prune)[^\n]*orphan/i);
  });
});

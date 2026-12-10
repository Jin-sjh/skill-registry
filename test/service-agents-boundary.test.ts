import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { explicitAgent } from '../src/service/agents.js';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src');

describe('explicitAgent 与 agent.ts 的解析一致', () => {
  const origArgv = process.argv;
  const origEnv = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    delete process.env.SKILLS_AGENT;
    delete process.env.SKILLS_AGENT_BY_APP;
  });
  afterEach(() => {
    process.argv = origArgv;
    for (const k of Object.keys(process.env)) if (!(k in origEnv)) delete process.env[k];
    Object.assign(process.env, origEnv);
    vi.resetModules();
  });

  const cases: Array<{ label: string; args: string[]; env?: string }> = [
    { label: '--agent x', args: ['--agent', 'codex'] },
    { label: '--agent=x', args: ['--agent=gemini'] },
    { label: '只有环境变量', args: [], env: 'trae' },
    { label: '都没有', args: [] },
    { label: '--agent 缺值但有环境变量', args: ['--agent'], env: 'trae' },
    { label: '--agent 缺值且无环境变量', args: ['--agent'] },
    { label: '--agent= 空值', args: ['--agent='], env: 'trae' },
    { label: '--agent 空字符串', args: ['--agent', ''] },
    { label: '--agent= 空值在前，后面还有 --agent', args: ['--agent=', '--agent', 'codex'] },
    { label: '两者都有', args: ['--agent', 'codex'], env: 'trae' },
  ];

  for (const c of cases) {
    it(c.label, async () => {
      process.argv = ['node', 'x', ...c.args];
      if (c.env) process.env.SKILLS_AGENT = c.env;
      const mod = await import('../src/agent.js');
      const expected = explicitAgent(process.argv, process.env) ?? 'workbuddy';
      expect(mod.AGENT_NAME).toBe(expected);
    });
  }
});

function importsOf(text: string, staticOnly = false): string[] {
  const out: string[] = [];
  const re = staticOnly
    ? /(?:^|\n)\s*(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g
    : /(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

// 计算入口文件的静态+动态 import 闭包。overrides 允许用虚拟内容替换某个文件，用于负向检查。
function closureOf(entry: string, overrides: Record<string, string> = {}, staticOnly = false, allowMissing = false) {
  const seen = new Set<string>();
  const external = new Set<string>();
  const walk = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = overrides[file] ?? readFileSync(file, 'utf8');
    for (const spec of importsOf(text, staticOnly)) {
      if (spec.startsWith('.')) {
        const ts = resolve(dirname(file), spec.replace(/\.js$/, '.ts'));
        if (allowMissing && !existsSync(ts)) {
          seen.add(ts); // 负向检查：模块尚未建立（如 sdk/client.ts）时也要能被发现
          continue;
        }
        expect(existsSync(ts), `${file} 引入了不存在的 ${spec}`).toBe(true);
        walk(ts);
      } else {
        external.add(spec);
      }
    }
  };
  walk(entry);
  const files = [...seen].map((f) => f.slice(SRC.length + 1).replace(/\\/g, '/')).sort();
  return { files, external: [...external] };
}

const FORBIDDEN = ['agent.ts', 'config.ts', 'electron/api.ts', 'index.ts', 'sdk/client.ts', 'sdk/index.ts', 'profiles.ts'];

describe('src/agents/resolve.ts（叶子模块）的依赖闭包', () => {
  const entry = join(SRC, 'agents', 'resolve.ts');

  it('只含 agents/resolve.ts、adapters/* 与 Node 内置、smol-toml', () => {
    const { files, external } = closureOf(entry);
    for (const f of files) {
      expect(f === 'agents/resolve.ts' || f.startsWith('adapters/'), `意外的依赖 ${f}`).toBe(true);
    }
    for (const bad of FORBIDDEN) expect(files).not.toContain(bad);
    for (const spec of external) {
      expect(spec.startsWith('node:') || spec === 'smol-toml', `意外的外部依赖 ${spec}`).toBe(true);
    }
  });

  it('负向检查：故意引入 agent / config / sdk/client / profiles 时必须被发现', () => {
    for (const bad of ['../agent.js', '../config.js', '../sdk/client.js', '../profiles.js']) {
      const text = readFileSync(entry, 'utf8') + `\nimport '${bad}';\n`;
      const { files } = closureOf(entry, { [entry]: text }, false, true);
      expect(files.some((f) => FORBIDDEN.includes(f)), `${bad} 没被发现`).toBe(true);
    }
  });
});

describe('src/service/agents.ts 的依赖闭包', () => {
  it('只多出自身，其余与叶子模块相同', () => {
    const { files } = closureOf(join(SRC, 'service', 'agents.ts'));
    for (const f of files) {
      expect(f === 'service/agents.ts' || f === 'agents/resolve.ts' || f.startsWith('adapters/'), `意外的依赖 ${f}`).toBe(true);
    }
    for (const bad of FORBIDDEN) expect(files).not.toContain(bad);
  });
});

describe('src/electron/main.ts 的静态依赖闭包', () => {
  const entry = join(SRC, 'electron', 'main.ts');

  it('不静态引入 agent / config / api / index，否则 Agent 会在选择之前被固定', () => {
    const { files } = closureOf(entry, {}, true);
    for (const bad of ['agent.ts', 'config.ts', 'electron/api.ts', 'index.ts']) {
      expect(files).not.toContain(bad);
    }
    // main.ts 直接引用叶子文件，不经 sdk/index.ts
    expect(files).toContain('agents/resolve.ts');
    expect(files).not.toContain('sdk/index.ts');
    // main.ts 通过动态 import 加载 api.js
    expect(importsOf(readFileSync(entry, 'utf8'))).toContain('./api.js');
    expect(importsOf(readFileSync(entry, 'utf8'), true)).not.toContain('./api.js');
  });
});

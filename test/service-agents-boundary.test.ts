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

function importsOf(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const out: string[] = [];
  const re = /(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

describe('src/service/agents.ts 的依赖闭包', () => {
  it('只含 profiles.ts 与 Node 内置模块、smol-toml，不含 agent/config/api/index', () => {
    const seen = new Set<string>();
    const external = new Set<string>();
    const walk = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      for (const spec of importsOf(file)) {
        if (spec.startsWith('.')) {
          const ts = resolve(dirname(file), spec.replace(/\.js$/, '.ts'));
          expect(existsSync(ts), `${file} 引入了不存在的 ${spec}`).toBe(true);
          walk(ts);
        } else {
          external.add(spec);
        }
      }
    };
    walk(join(SRC, 'service', 'agents.ts'));

    const files = [...seen].map((f) => f.slice(SRC.length + 1).replace(/\\/g, '/')).sort();
    expect(files).toEqual(['profiles.ts', 'service/agents.ts']);
    for (const bad of ['agent.ts', 'config.ts', 'electron/api.ts', 'index.ts']) {
      expect(files).not.toContain(bad);
    }
    for (const spec of external) {
      expect(spec.startsWith('node:') || spec === 'smol-toml', `意外的外部依赖 ${spec}`).toBe(true);
    }
  });
});

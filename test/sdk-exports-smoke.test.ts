// C6 任务 7.3：包的对外入口。exports 指向 SDK 入口与类型声明；main 与 bin 不变；
// 稳定与实验性分组的标注写在 client 类型上。构建产物存在时，再经包名自引用实际调用一次。
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as sdk from '../src/sdk/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

describe('package.json 的对外入口', () => {
  it('exports 指向 SDK 入口与类型声明；main 与 bin 不变', () => {
    expect(pkg.exports['.']).toEqual({ types: './dist/sdk/index.d.ts', import: './dist/sdk/index.js' });
    expect(pkg.types).toBe('./dist/sdk/index.d.ts');
    expect(pkg.main).toBe('dist/electron/main.js');
    expect(pkg.bin).toEqual({ skills: 'dist/index.js' });
    expect(pkg.files).toContain('!dist/electron/**/*.d.ts');
  });

  it('SDK 入口导出约定的函数', () => {
    for (const name of ['createClient', 'clientFor', 'buildContext', 'detectAgents', 'resolveDefaultAgent', 'knownAgents', 'findProjectRoot', 'actionCode', 'SdkError', 'isSdkError']) {
      expect(typeof (sdk as Record<string, unknown>)[name]).toBe('function');
    }
  });

  it('client 类型上的稳定性标注：scene / registry / harness / mcp / backups / doctor 为 @experimental，其余不是', () => {
    const text = readFileSync(join(ROOT, 'src', 'sdk', 'client.ts'), 'utf8');
    const body = text.slice(text.indexOf('export interface Client'));
    const tagOf = (group: string): string => {
      const at = body.search(new RegExp(`\\n  ${group}: \\{`));
      expect(at).toBeGreaterThan(0);
      const before = body.slice(0, at);
      return before.slice(before.lastIndexOf('/**'));
    };
    for (const g of ['scene', 'registry', 'harness', 'mcp', 'backups', 'doctor']) expect(tagOf(g)).toContain('@experimental');
    for (const g of ['agent', 'sync', 'links', 'settings']) expect(tagOf(g)).not.toContain('@experimental');
    // scene-model 任务 7.5：新分组为实验性；harness 另标过期
    for (const g of ['projects', 'config', 'migrate']) expect(tagOf(g), g).toContain('@experimental');
    expect(tagOf('harness')).toContain('@deprecated');
    for (const g of ['agent', 'sync', 'links', 'settings']) expect(tagOf(g)).not.toContain('@deprecated');
  });

  it('多 Agent 入口 createWorkbench 标为实验性（scene-model 任务 7.5）', () => {
    const text = readFileSync(join(ROOT, 'src', 'sdk', 'workbench.ts'), 'utf8');
    const at = text.indexOf('export function createWorkbench');
    const before = text.slice(0, at);
    expect(before.slice(before.lastIndexOf('/**'))).toContain('@experimental');
    expect(typeof (sdk as Record<string, unknown>).createWorkbench).toBe('function');
  });
});

describe.skipIf(!existsSync(join(ROOT, 'dist', 'sdk', 'index.js')))('经包名自引用（需要先 npm run build）', () => {
  it('import("skill-registry-cli") 得到 createClient，在临时 home 下可用；类型声明存在', async () => {
    expect(existsSync(join(ROOT, 'dist', 'sdk', 'index.d.ts'))).toBe(true);
    const mod = await import(/* @vite-ignore */ pkg.name);
    const home = mkdtempSync(join(tmpdir(), 'sdk-smoke-'));
    try {
      const c = mod.createClient({ agent: 'claude-code', home, env: {} });
      expect(c.agent.info().name).toBe('claude-code');
      expect(c.settings.get().link).toBe('symlink');
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});

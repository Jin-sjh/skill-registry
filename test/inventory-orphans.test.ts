// registry-foundation C4 任务 5.1：孤立版本只读（规格 skill-inventory“孤立版本只读”“store prune 作为别名保留”）。
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveProjectConfig } from '../src/config.js';
import { createClient } from '../src/sdk/index.js';
import { cli, makeCwd } from './_cli.js';
import { skillMd } from './_zip.js';

let base: string;
let home: string;
let cwd: string;
let registry: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sr-orphans-'));
  home = join(base, 'home');
  cwd = makeCwd(base);
  registry = join(home, '.skills-registry');
  plant('alpha', '1.0.0');
  plant('alpha', '1.2.0');
  plant('beta', '1.0.0');
  client('claude-code').settings.set({ mode: 'strict' });
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

function plant(name: string, version: string, extra = ''): string {
  const dir = join(registry, name, version);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), skillMd(name, version));
  if (extra) writeFileSync(join(dir, 'data.bin'), extra);
  return dir;
}
function client(agent: string, projectRoot?: string) {
  return createClient({ agent, home, projectRoot, env: {} });
}
const AGENT = ['--agent', 'claude-code'];
const run = (...args: string[]) => cli([...AGENT, ...args], { home, cwd });
const runJson = (...args: string[]) => JSON.parse(cli([...AGENT, '--json', ...args], { home, cwd }).out).data;
const keys = (list: Array<{ name: string; version: string }>) => list.map((o) => `${o.name}@${o.version}`).sort();
function snapshot(root: string): string[] {
  const out: string[] = [];
  const walk = (abs: string, rel: string): void => {
    for (const name of readdirSync(abs).sort()) {
      const a = join(abs, name);
      const r = rel ? `${rel}/${name}` : name;
      if (lstatSync(a).isDirectory()) {
        out.push(`${r}/`);
        walk(a, r);
      } else out.push(`${r} = ${readFileSync(a, 'utf8')}`);
    }
  };
  walk(root, '');
  return out;
}

describe('孤立版本的判断范围', () => {
  it('没有任何场景订阅时，全部版本都是孤立的；结果带实际目录与占用空间', () => {
    const big = plant('big', '1.0.0', 'x'.repeat(3000));
    const orphans = client('claude-code').registry.orphans();
    expect(keys(orphans)).toEqual(['alpha@1.0.0', 'alpha@1.2.0', 'beta@1.0.0', 'big@1.0.0']);
    const o = orphans.find((x) => x.name === 'big')!;
    expect(o.path).toBe(big);
    expect(o.bytes).toBe(3000 + Buffer.byteLength(skillMd('big', '1.0.0')));
  });

  it('当前 Agent 订阅的版本不是孤立的；同名的低版本是', () => {
    client('claude-code').scene.add('alpha');
    expect(keys(client('claude-code').registry.orphans())).toEqual(['alpha@1.0.0', 'beta@1.0.0']);
  });

  it('另一个 Agent 在用：不列为孤立版本', () => {
    const codex = client('codex');
    codex.settings.set({ mode: 'strict', link: 'copy' });
    codex.scene.create('work');
    codex.scene.add('beta@1.0.0', { scene: 'work' }); // 不是 codex 的激活场景也算
    expect(keys(client('claude-code').registry.orphans())).toEqual(['alpha@1.0.0', 'alpha@1.2.0']);
  });

  it('不共用注册表的 Agent 不算', () => {
    const codex = client('codex');
    codex.settings.set({ mode: 'strict', shareRegistry: false });
    expect(keys(client('claude-code').registry.orphans())).toContain('beta@1.0.0');
  });

  it('当前项目的 .skills.toml 一并计入', () => {
    saveProjectConfig(cwd, { inherit_global: true, scenes: { work: { project: ['alpha@1.0.0'] } } });
    expect(keys(client('claude-code', cwd).registry.orphans())).toEqual(['alpha@1.2.0', 'beta@1.0.0']);
  });

  it('备份目录与安装临时目录不被当作技能', () => {
    mkdirSync(join(registry, '.backups', 'uninstall', 'x@1.0.0.2026', 'content'), { recursive: true });
    writeFileSync(join(registry, '.backups', 'uninstall', 'x@1.0.0.2026', 'content', 'SKILL.md'), skillMd('x', '1.0.0'));
    mkdirSync(join(registry, '.tmp-install-1-1', 'y'), { recursive: true });
    writeFileSync(join(registry, '.tmp-install-1-1', 'y', 'SKILL.md'), skillMd('y', '1.0.0'));
    expect(keys(client('claude-code').registry.orphans())).toEqual(['alpha@1.0.0', 'alpha@1.2.0', 'beta@1.0.0']);
  });
});

describe('命令行：只列出，从不删除', () => {
  it('store orphans 列出版本、占用空间与目录，注册表不变', () => {
    client('claude-code').scene.add('alpha');
    const before = snapshot(registry);
    const r = run('store', 'orphans');
    expect(r.code).toBe(0);
    expect(r.out).toContain('2 个不被任何场景选中的版本');
    expect(r.out).toMatch(/alpha@1\.0\.0\s+\d+ B\s+/);
    expect(r.out).toContain(join(registry, 'beta', '1.0.0'));
    expect(r.out).toContain('只列出，不删除');
    expect(r.out).toContain('skills uninstall');
    expect(r.out).not.toContain('alpha@1.2.0');
    expect(snapshot(registry)).toEqual(before);
  });

  it('没有孤立版本', () => {
    client('claude-code').settings.set({ mode: 'lenient' }); // 空订阅选中全部（每个技能的最高版本）
    rmSync(join(registry, 'alpha', '1.0.0'), { recursive: true });
    expect(run('store', 'orphans').out).toContain('没有孤立版本');
  });

  it('list --orphans 的输出与 store orphans 相同', () => {
    expect(run('list', '--orphans').out).toBe(run('store', 'orphans').out);
    expect(runJson('list', '--orphans')).toEqual(runJson('store', 'orphans'));
  });

  it('store prune 是别名：输出相同并多一行改名提示；带任何参数都不删除', () => {
    const before = snapshot(registry);
    const orphans = run('store', 'orphans').out;
    for (const extra of [[], ['--dry-run'], ['--apply'], ['--force', '--yes']]) {
      const r = run('store', 'prune', ...extra);
      expect(r.out).toBe(`${orphans}\n\`store prune\` 已改名为 \`store orphans\`，从不删除。`);
    }
    expect(snapshot(registry)).toEqual(before);
    expect(runJson('store', 'prune')).toMatchObject({ renamedTo: 'store orphans' });
    expect(keys(runJson('store', 'prune').orphans)).toEqual(keys(runJson('store', 'orphans').orphans));
  });

  it('store 不带子命令或子命令未知：用法', () => {
    expect(run('store').err).toContain('用法: skills store orphans');
    expect(run('store', 'gc').err).toContain('用法: skills store orphans');
  });
});

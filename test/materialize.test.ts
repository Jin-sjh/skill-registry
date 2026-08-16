import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { materialize } from '../src/materialize.js';
import type { ResolvedSkill } from '../src/types.js';

const TMP = '/tmp/skillmgr-test';
const REG = join(TMP, 'registry');
const VIEW = join(TMP, 'view');

function setup() {
  rmSync(TMP, { recursive: true, force: true });
  for (const n of ['a', 'b', 'x']) {
    const d = join(REG, n, '1.0.0');
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'SKILL.md'), `---\nname: ${n}\n---\n# ${n}`);
  }
  mkdirSync(VIEW, { recursive: true });
  // 视图里预先有一个多余项 x（应被 prune 移除）
  mkdirSync(join(VIEW, 'x'), { recursive: true });
  writeFileSync(join(VIEW, 'x', 'SKILL.md'), '# x');
}

const resolved: ResolvedSkill[] = [
  { name: 'a', version: '1.0.0', dir: join(REG, 'a', '1.0.0'), dependsOn: [] },
  { name: 'b', version: '1.0.0', dir: join(REG, 'b', '1.0.0'), dependsOn: [] },
];

afterAll(() => rmSync(TMP, { recursive: true, force: true }));

describe('materialize', () => {
  it('dry-run 不改动视图', () => {
    setup();
    materialize(resolved, 'copy', false, true, VIEW);
    expect(existsSync(join(VIEW, 'a'))).toBe(false);
    expect(existsSync(join(VIEW, 'x'))).toBe(true); // 原样
  });

  it('copy 模式物化解析集', () => {
    setup();
    materialize(resolved, 'copy', false, false, VIEW);
    expect(readFileSync(join(VIEW, 'a', 'SKILL.md'), 'utf8')).toContain('# a');
    expect(readFileSync(join(VIEW, 'b', 'SKILL.md'), 'utf8')).toContain('# b');
  });

  it('symlink 模式只在视图放链接', () => {
    setup();
    materialize(resolved, 'symlink', false, false, VIEW);
    expect(lstatSync(join(VIEW, 'a')).isSymbolicLink()).toBe(true);
    expect(lstatSync(join(VIEW, 'b')).isSymbolicLink()).toBe(true);
  });

  it('contents 模式为真实目录 + 内部文件级 symlink（兼容不跟随目录 symlink 的工具）', () => {
    setup();
    materialize(resolved, 'symlink', false, false, VIEW, 'SKILL.md', 'contents');
    // 顶层是真实目录（非 symlink），避免 Claude Code 等不扫描目录级 symlink
    expect(lstatSync(join(VIEW, 'a')).isSymbolicLink()).toBe(false);
    expect(lstatSync(join(VIEW, 'a')).isDirectory()).toBe(true);
    // 内部 SKILL.md 是文件级 symlink，内容可达
    expect(lstatSync(join(VIEW, 'a', 'SKILL.md')).isSymbolicLink()).toBe(true);
    expect(readFileSync(join(VIEW, 'a', 'SKILL.md'), 'utf8')).toContain('# a');
  });

  it('prune 移除解析集外的视图项', () => {
    setup();
    materialize(resolved, 'copy', true, false, VIEW);
    expect(existsSync(join(VIEW, 'a'))).toBe(true);
    expect(existsSync(join(VIEW, 'b'))).toBe(true);
    expect(existsSync(join(VIEW, 'x'))).toBe(false); // 被移除
  });

  it('prune 永不删除非技能文件（.DS_Store / .bak / 元数据）', () => {
    setup();
    writeFileSync(join(VIEW, '.DS_Store'), '');
    writeFileSync(join(VIEW, 'agent-created-skills.json'), '{}');
    mkdirSync(join(VIEW, 'llm-wiki-init.bak.123'), { recursive: true });
    materialize(resolved, 'copy', true, false, VIEW);
    expect(existsSync(join(VIEW, '.DS_Store'))).toBe(true);
    expect(existsSync(join(VIEW, 'agent-created-skills.json'))).toBe(true);
    expect(existsSync(join(VIEW, 'llm-wiki-init.bak.123'))).toBe(true);
  });
});

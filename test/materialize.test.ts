import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { materialize } from '../src/materialize.js';
import type { ResolvedSkill } from '../src/types.js';

const TMP = '/tmp/skillmgr-test';
const REG = join(TMP, 'registry');
const VIEW = join(TMP, 'view');

// Windows 未开开发者模式/无管理员权限时无法创建 symlink，依赖真实 symlink 的断言据此跳过。
const CAN_SYMLINK = (() => {
  const probe = mkdtempSync(join(tmpdir(), 'skillmgr-symlink-probe-'));
  try {
    writeFileSync(join(probe, 'src'), '');
    symlinkSync(join(probe, 'src'), join(probe, 'link'));
    return true;
  } catch {
    return false;
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
})();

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

  it('symlink 不可用时 dir 模式退化为复制，内容可读且动作如实标注', () => {
    setup();
    const actions = materialize(resolved, 'symlink', false, false, VIEW);
    expect(readFileSync(join(VIEW, 'a', 'SKILL.md'), 'utf8')).toContain('# a');
    const isLink = lstatSync(join(VIEW, 'a')).isSymbolicLink();
    expect(actions.some((a) => a.startsWith(isLink ? 'symlink ' : 'copy('))).toBe(true);
  });

  it('symlink 不可用时 contents 模式不中断，内容可读且动作如实标注', () => {
    setup();
    const actions = materialize(resolved, 'symlink', false, false, VIEW, 'SKILL.md', 'contents');
    expect(lstatSync(join(VIEW, 'a')).isDirectory()).toBe(true);
    expect(readFileSync(join(VIEW, 'a', 'SKILL.md'), 'utf8')).toContain('# a');
    const isLink = lstatSync(join(VIEW, 'a', 'SKILL.md')).isSymbolicLink();
    expect(actions.some((a) => a.startsWith(isLink ? 'symlink(contents)' : 'copy(contents'))).toBe(true);
  });

  it.skipIf(!CAN_SYMLINK)('symlink 模式只在视图放链接', () => {
    setup();
    materialize(resolved, 'symlink', false, false, VIEW);
    expect(lstatSync(join(VIEW, 'a')).isSymbolicLink()).toBe(true);
    expect(lstatSync(join(VIEW, 'b')).isSymbolicLink()).toBe(true);
  });

  it.skipIf(!CAN_SYMLINK)('contents 模式为真实目录 + 内部文件级 symlink（兼容不跟随目录 symlink 的工具）', () => {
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

  // scene-model 任务 4.3：按锁收窄只移除 .skills.lock 记录过的条目
  describe('按锁收窄（narrowTo）', () => {
    function withHandPlaced() {
      setup();
      mkdirSync(join(VIEW, 'mine'), { recursive: true }); // 用户手放，不在锁里
      writeFileSync(join(VIEW, 'mine', 'SKILL.md'), '# mine');
    }

    it('只移除锁里记录过且不在解析结果里的条目，手放目录保留', () => {
      withHandPlaced();
      const actions = materialize(resolved, 'copy', false, false, VIEW, 'SKILL.md', 'dir', { narrowTo: new Set(['x', 'a']) });
      expect(existsSync(join(VIEW, 'x'))).toBe(false);
      expect(existsSync(join(VIEW, 'mine'))).toBe(true);
      expect(existsSync(join(VIEW, 'a'))).toBe(true); // 在解析结果里：保留并更新
      expect(actions).toContain(`已移除 ${join(VIEW, 'x')}`);
      expect(actions).toContain(`(未 prune，保留) ${join(VIEW, 'mine')}`);
    });

    it('dry-run 只报告将移除的锁内条目，不改动', () => {
      withHandPlaced();
      const actions = materialize(resolved, 'copy', false, true, VIEW, 'SKILL.md', 'dir', { narrowTo: new Set(['x']) });
      expect(actions).toContain(`[dry-run] 将移除 ${join(VIEW, 'x')}`);
      expect(existsSync(join(VIEW, 'x'))).toBe(true);
    });

    it('空的锁记录不移除任何条目', () => {
      withHandPlaced();
      materialize(resolved, 'copy', false, false, VIEW, 'SKILL.md', 'dir', { narrowTo: new Set() });
      expect(existsSync(join(VIEW, 'x'))).toBe(true);
      expect(existsSync(join(VIEW, 'mine'))).toBe(true);
    });

    it('prune 照旧移除全部解析集外的技能项（sync --prune 回归），不受 narrowTo 影响', () => {
      withHandPlaced();
      materialize(resolved, 'copy', true, false, VIEW, 'SKILL.md', 'dir', { narrowTo: new Set(['x']) });
      expect(existsSync(join(VIEW, 'x'))).toBe(false);
      expect(existsSync(join(VIEW, 'mine'))).toBe(false);
    });
  });
});

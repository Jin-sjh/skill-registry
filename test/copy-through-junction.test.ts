// 源目录是 junction / 符号链接时（别的工具建的技能目录），复制必须跟随链接取内容，
// 不能在目标处建符号链接（Windows 无权限时报 EPERM，导入中断）。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMigrate, type MigratePlan } from '../src/registry.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'junc-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('复制跟随 junction（desktop-ui-v2 阶段 7 后的缺陷修复）', () => {
  it('runMigrate：源是 junction 时复制真实内容，不在目标建符号链接', () => {
    const real = join(dir, 'agents', 'skills', 'frontend-design');
    mkdirSync(real, { recursive: true });
    writeFileSync(join(real, 'SKILL.md'), '---\nname: frontend-design\n---\n');
    const viewLink = join(dir, 'claude', 'skills', 'frontend-design');
    mkdirSync(join(dir, 'claude', 'skills'), { recursive: true });
    symlinkSync(real, viewLink, 'junction');
    const registry = join(dir, 'registry');
    const plan: MigratePlan = { name: 'frontend-design', version: '0.0.0', from: viewLink, to: join(registry, 'frontend-design', '0.0.0'), exists: false } as MigratePlan;
    const log = runMigrate([plan], false, registry);
    expect(log.join('\n')).toContain('copied frontend-design@0.0.0');
    expect(readFileSync(join(registry, 'frontend-design', '0.0.0', 'SKILL.md'), 'utf8')).toContain('frontend-design');
    expect(existsSync(join(registry, 'frontend-design', '0.0.0', 'SKILL.md'))).toBe(true);
  });
});

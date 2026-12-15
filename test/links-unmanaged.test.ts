// 链接状态：视图里有、但不在当前场景里的真实技能目录，要单独列为“未纳管”（工作台不再只显示“无技能”）。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildContext } from '../src/sdk/context.js';
import { linksStatus } from '../src/service/links.js';

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'unmanaged-'));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe('链接状态：未纳管的技能', () => {
  it('视图里有真实技能目录但场景里没有时，列入 unmanaged，不计入 entries', () => {
    const ctx = buildContext({ agent: 'claude-code', home, env: { USERPROFILE: home, HOME: home } });
    const view = ctx.paths.viewDir;
    mkdirSync(join(view, 'my-tool'), { recursive: true });
    writeFileSync(join(view, 'my-tool', 'SKILL.md'), '---\nname: my-tool\n---\n');
    mkdirSync(join(view, 'not-a-skill'), { recursive: true }); // 没有 SKILL.md，不算技能
    const r = linksStatus(ctx, 'global');
    expect(r.errors).toEqual([]);
    expect(r.entries).toEqual([]);
    expect(r.unmanaged).toEqual(['my-tool']);
  });

  it('视图不存在时 unmanaged 为空数组', () => {
    const ctx = buildContext({ agent: 'claude-code', home, env: { USERPROFILE: home, HOME: home } });
    expect(linksStatus(ctx, 'global').unmanaged).toEqual([]);
  });
});

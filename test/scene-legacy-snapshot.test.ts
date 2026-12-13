// scene-model C0（任务 1.2）：旧行为快照，作为迁移核对（任务 3.2）与已有命令结论对比（任务 7.1）的参照。
// 快照的计算在 fixtures/scene-legacy/snapshot.ts（任务 3.2 起与迁移核对共用）。
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { FIXTURES, buildFixture } from './fixtures/scene-legacy/build.js';
import { legacySnapshot } from './fixtures/scene-legacy/snapshot.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('scene-legacy 旧行为快照', () => {
  it.each(FIXTURES)('%s', (name) => {
    const home = mkdtempSync(join(tmpdir(), 'sl-'));
    dirs.push(home);
    const fx = buildFixture(name, home);
    expect(legacySnapshot(home, fx.project, fx.agents)).toMatchSnapshot();
  });
});

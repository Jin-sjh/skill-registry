// hashSkillDir 有进程内缓存：内容没变时不重读文件；改过（大小或修改时间变化）后必须得到新哈希。
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hashSkillDir } from '../src/crypto.js';

describe('hashSkillDir 缓存', () => {
  it('内容变化后哈希随之变化，未变化时结果稳定', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hc-'));
    try {
      mkdirSync(join(dir, 'sub'));
      writeFileSync(join(dir, 'SKILL.md'), 'aaaa');
      writeFileSync(join(dir, 'sub', 'x.md'), 'bbbb');
      const h1 = hashSkillDir(dir);
      expect(hashSkillDir(dir)).toBe(h1);
      writeFileSync(join(dir, 'SKILL.md'), 'cccc'); // 同样大小，靠修改时间区分
      utimesSync(join(dir, 'SKILL.md'), new Date(), new Date(Date.now() + 5000));
      const h2 = hashSkillDir(dir);
      expect(h2).not.toBe(h1);
      writeFileSync(join(dir, 'sub', 'x.md'), 'bbbbbb'); // 大小变化
      expect(hashSkillDir(dir)).not.toBe(h2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

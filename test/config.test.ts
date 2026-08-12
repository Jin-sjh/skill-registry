import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  activeProjectEnabled,
  defaultProjectConfig,
  loadProjectConfig,
  projectConfigPath,
  projectLockPath,
  projectViewDir,
  saveProjectConfig,
} from '../src/config.js';

describe('project config', () => {
  it('在项目根目录读写同名场景', () => {
    const root = mkdtempSync(join(tmpdir(), 'skill-registry-config-'));
    try {
      const cfg = defaultProjectConfig();
      cfg.name = 'demo';
      cfg.scenes.work = { project: ['vue-debug-helper'] };
      saveProjectConfig(root, cfg);
      const loaded = loadProjectConfig(root);
      expect(loaded.inherit_global).toBe(true);
      expect(loaded.name).toBe('demo');
      expect(activeProjectEnabled(loaded, 'work')).toEqual(['vue-debug-helper']);
      expect(projectConfigPath(root)).toBe(join(root, '.skills.toml'));
      expect(projectViewDir(root)).toBe(join(root, '.workbuddy', 'skills'));
      expect(projectLockPath(root)).toBe(join(root, '.skills.lock'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

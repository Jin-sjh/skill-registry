// SDK 结果结构（agent-adapter-sdk 任务 4.1）：动作条目的字段名、每个输出句式的 code 归类、SdkError 的错误码。
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig, loadProjectConfig } from '../src/config.js';
import { readHarnessLock } from '../src/lock.js';
import { SdkError, isSdkError, toSdkError } from '../src/sdk/errors.js';
import { actionCode, labeledAction, toAction } from '../src/sdk/result.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sdk-shape-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('动作条目', () => {
  it('字段名固定为 code / message（两参数形式另有 label / path）', () => {
    expect(Object.keys(toAction('symlink /a -> /b')).sort()).toEqual(['code', 'message']);
    const labeled = labeledAction('已备份全局视图 ->', '/v.bak.1');
    expect(labeled).toEqual({ code: 'backup.created', message: '已备份全局视图 -> /v.bak.1', label: '已备份全局视图 ->', path: '/v.bak.1' });
  });

  // 每个句式取自 materialize / harness / registry 的实际输出（C0 逐分支快照中的同一批句子）
  it.each([
    ['[dry-run] 将移除 /v/old', 'prune.dry-run'],
    ['已移除 /v/old', 'prune.removed'],
    ['(未 prune，保留) /v/old', 'prune.kept'],
    ['[dry-run] 将 symlink /r/a/1.0.0 -> /v/a', 'link.dry-run'],
    ['[dry-run] 将 copy /r/a/1.0.0 -> /v/a', 'link.dry-run'],
    ['copy /r/a/1.0.0 -> /v/a', 'link.copy'],
    ['copy(symlink 不可用，已复制) /r/a/1.0.0 -> /v/a', 'link.copy-fallback'],
    ['copy(contents，symlink 不可用，已复制) /r/a/1.0.0 -> /v/a/', 'link.contents-copy-fallback'],
    ['symlink(contents) /r/a/1.0.0 -> /v/a/', 'link.contents'],
    ['symlink /r/a/1.0.0 -> /v/a', 'link.symlink'],
    ['已备份全局视图 ->', 'backup.created'],
    ['已备份项目视图 ->', 'backup.created'],
    ['备份不存在: /v.bak.1', 'backup.missing'],
    ['已恢复视图 <- /v.bak.1', 'view.restored'],
    ['[dry-run] 将移除 harness 管理的 server old', 'mcp.remove.dry-run'],
    ['[dry-run] 将写入 server search -> /h/.mcp.json', 'mcp.write.dry-run'],
    ['已备份 /h/.mcp.json -> /h/.mcp.json.bak.1', 'file.backed-up'],
    ['已写入 2 个 MCP server -> /h/.mcp.json', 'mcp.written'],
    ['启用的 MCP 列表为空且目标不存在，跳过写入', 'mcp.write.skipped'],
    ['提示：请在 copilot 的 UI 中选择模型 gpt（本工具不写入模型配置）', 'model.ui-hint'],
    ['[dry-run] 将写入模型 m 并收窄 availableModels -> /h/models.json', 'model.write.dry-run'],
    ['已写入模型 m（availableModels 收窄为 [m]）-> /h/models.json', 'model.written'],
    ['[dry-run] 将设置 /h/settings.json 的 model = m', 'model.field.dry-run'],
    ['已设置 /h/settings.json 的 model = m', 'model.field.set'],
    ['已恢复 /h/.mcp.json <- /h/.mcp.json.bak.1', 'file.restored'],
    ['skip (exists) a@1.0.0', 'migrate.skip'],
    ['[dry-run] would copy /v/a -> /r/a/1.0.0', 'migrate.dry-run'],
    ['copied a@1.0.0', 'migrate.copied'],
    ['[dry-run] 并入 /old/a -> /r/a/1.0.0', 'migrate.legacy-dry-run'],
    ['并入 a@1.0.0 (来自 /old)', 'migrate.legacy'],
    // scene-model 按目标文件投影（projection/target.ts）的句式（C6 打开自动迁移后经 harness use 暴露，补归类）
    ['[dry-run] 将移除受管的 server old -> /h/.mcp.json', 'mcp.remove.dry-run'],
    ['已移除受管的 server old -> /h/.mcp.json', 'mcp.removed'],
    ['已写入 server search -> /h/.mcp.json', 'mcp.written'],
    ['[dry-run] 将设置模型 sonnet -> /h/settings.json', 'model.write.dry-run'],
    ['已设置模型 sonnet -> /h/settings.json', 'model.written'],
    ['完全没见过的句子', 'other'],
  ])('%s → %s', (message, code) => {
    expect(actionCode(message)).toBe(code);
  });
});

// 从 C0 的逐分支文本快照里取出全部动作句子：materialize 快照里的数组元素都是动作；
// harness 快照只取 actions / missing / restored 数组（warnings、errors 不是动作）。
function snapshotActions(file: string, keys?: Set<string>): string[] {
  const out: string[] = [];
  const stack: Array<string | null> = [];
  for (const line of readFileSync(join(__dirname, '__snapshots__', file), 'utf8').split(/\r?\n/)) {
    const open = /^\s*(?:"([^"]+)": )?\[$/.exec(line);
    if (open) {
      stack.push(open[1] ?? null);
      continue;
    }
    if (/^\s*\],?$/.test(line)) {
      stack.pop();
      continue;
    }
    const item = /^\s*"(.*)",$/.exec(line);
    if (item && stack.length && (!keys || keys.has(stack[stack.length - 1] ?? ''))) out.push(item[1]);
  }
  return out;
}

describe('C0 逐分支快照中的每个动作句子都有归类', () => {
  it.each([
    ['materialize-text-branches.test.ts.snap', undefined],
    ['harness-text-branches.test.ts.snap', new Set(['actions', 'missing', 'restored'])],
  ])('%s', (file, keys) => {
    const lines = snapshotActions(file, keys);
    expect(lines.length).toBeGreaterThan(5);
    expect(lines.filter((l) => actionCode(l) === 'other')).toEqual([]);
  });
});

describe('SdkError', () => {
  it('全局配置无法解析 → CONFIG_PARSE，message 为解析器原文', () => {
    const file = join(dir, 'config.toml');
    writeFileSync(file, 'active_scene = [unclosed\n');
    let caught: unknown;
    try {
      loadConfig(file);
    } catch (e) {
      caught = e;
    }
    expect(isSdkError(caught)).toBe(true);
    const e = caught as SdkError;
    expect(e.code).toBe('CONFIG_PARSE');
    expect(e.path).toBe(file);
    expect(e.message).toBe((e.cause as Error).message);
  });

  it('项目配置无法解析 → PROJECT_CONFIG_PARSE', () => {
    writeFileSync(join(dir, '.skills.toml'), '[scenes\n');
    expect(() => loadProjectConfig(dir)).toThrowError(expect.objectContaining({ code: 'PROJECT_CONFIG_PARSE' }));
  });

  it('harness.lock 损坏 → LOCK_CORRUPT，message 与改造前相同', () => {
    const file = join(dir, 'harness.lock');
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, 'harness = [\n');
    expect(() => readHarnessLock(file)).toThrowError(expect.objectContaining({ code: 'LOCK_CORRUPT' }));
    expect(() => readHarnessLock(file)).toThrowError(/^harness lock 无法读取或解析: .*请修复或删除该文件后重试。$/);
  });

  it('toSdkError 把其他异常归为 INTERNAL', () => {
    expect(toSdkError(new Error('boom'))).toMatchObject({ code: 'INTERNAL', message: 'boom' });
    const original = new SdkError('PATH_UNSAFE', 'x');
    expect(toSdkError(original)).toBe(original);
  });
});

// scene-model 任务 7.5：稳定分组 settings 的语义不变——不触发迁移、只改当前 Agent 的配置
describe('scene-model：settings.set 不触发迁移', () => {
  it('旧配置未迁移时 settings.set 只改该 Agent 的 mode，不创建共享场景文件', async () => {
    const { mkdtempSync: mk, rmSync: rm, existsSync: ex, readFileSync: rf } = await import('node:fs');
    const { tmpdir: td } = await import('node:os');
    const { join: j } = await import('node:path');
    const { buildFixture, sandboxEnv } = await import('./fixtures/scene-legacy/build.js');
    const { workbenchPath } = await import('../src/scenes/workbench.js');
    const { createClient: cc } = await import('../src/sdk/index.js');
    const home = mk(j(td(), 'sm-set-'));
    try {
      buildFixture('multi-diff', home);
      const c = cc({ agent: 'claude-code', home, env: sandboxEnv(home) });
      const other = cc({ agent: 'codex', home, env: sandboxEnv(home) });
      const otherBefore = rf(other.context.paths.configFile, 'utf8');
      c.settings.set({ mode: 'strict' });
      expect(c.settings.get().mode).toBe('strict');
      expect(ex(workbenchPath(home))).toBe(false);
      expect(rf(other.context.paths.configFile, 'utf8')).toBe(otherBefore);
    } finally {
      rm(home, { recursive: true, force: true });
    }
  });
});

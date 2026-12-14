// 特征测试：固定桌面端 API 中 harness、MCP 定义与项目订阅相关分支的当前行为，供“抽取共享服务层”重构前后比对。
// 所有路径都落在临时的 USERPROFILE / HOME 下，不触碰真实用户目录。
// 断言的是当前实现的行为，即使它与 CLI 不一致（例如 harnessUse 缺场景时没有警告）。

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

type Dispatch = (method: string, params?: Record<string, any>) => { ok: boolean; data?: any; error?: string };

let sandbox: string;
let project: string;
let dispatch: Dispatch;
const savedEnv: Record<string, string | undefined> = {};

function writeSkill(name: string, version: string): void {
  const dir = join(sandbox, '.skills-registry', name, version);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\nversion: ${version}\ndescription: fixture ${name}\n---\n\n# ${name}\n`);
}

beforeAll(async () => {
  sandbox = mkdtempSync(join(tmpdir(), 'skill-registry-api-harness-char-'));
  project = join(sandbox, 'proj');
  mkdirSync(project, { recursive: true });
  for (const key of ['USERPROFILE', 'HOME', 'SKILLS_AGENT']) savedEnv[key] = process.env[key];
  process.env.USERPROFILE = sandbox;
  process.env.HOME = sandbox;
  delete process.env.SKILLS_AGENT;
  writeSkill('demo-alpha', '1.0.0');
  writeSkill('demo-alpha', '1.2.0');
  writeSkill('demo-beta', '0.1.0');
  const api = await import('../src/electron/api.js');
  dispatch = api.dispatch as Dispatch;
  dispatch('addScene', { name: 'work' });
});

afterAll(() => {
  for (const key of Object.keys(savedEnv)) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  rmSync(sandbox, { recursive: true, force: true });
});

describe('desktop API 特征：MCP 定义', () => {
  it('mcpAdd 成功时返回 ok 与定义', () => {
    const r = dispatch('mcpAdd', { name: 'demo-search', type: 'stdio', command: 'npx', args: ['-y', 'mcp-search'] });
    expect(r.ok).toBe(true);
    expect(r.data.ok).toBe(true);
    expect(r.data.def.name).toBe('demo-search');
  });

  it('mcpAdd 重复名的错误被包在 ok:true 的 data 里（非标准形态，现状保留）', () => {
    const r = dispatch('mcpAdd', { name: 'demo-search', type: 'stdio', command: 'npx' });
    expect(r).toEqual({ ok: true, data: { error: 'MCP 定义 demo-search 已存在。' } });
  });

  it('mcpList 返回 stdio 与 remote 的展示字段', () => {
    dispatch('mcpAdd', { name: 'demo-remote', type: 'remote', url: 'https://mcp.example.com/db' });
    const r = dispatch('mcpList');
    expect(r.ok).toBe(true);
    expect(r.data).toEqual(
      expect.arrayContaining([
        { name: 'demo-search', type: 'stdio', detail: 'npx -y mcp-search' },
        { name: 'demo-remote', type: 'remote', detail: 'https://mcp.example.com/db' },
      ]),
    );
  });

  it('mcpRemove 对不存在的定义返回 ok:false', () => {
    expect(dispatch('mcpRemove', { name: 'no-such' })).toEqual({ ok: false, error: 'MCP 定义 no-such 不存在。' });
  });

  it('mcpRemove 删除已存在的定义', () => {
    const r = dispatch('mcpRemove', { name: 'demo-remote' });
    expect(r.ok).toBe(true);
    expect(dispatch('mcpList').data.map((d: any) => d.name)).not.toContain('demo-remote');
  });
});

describe('desktop API 特征：harness 配置', () => {
  it('harnessAdd 默认绑定当前场景，重复添加返回 ok:false', () => {
    expect(dispatch('harnessAdd', { name: 'dev', scene: 'work' }).ok).toBe(true);
    expect(dispatch('harnessAdd', { name: 'dev', scene: 'work' })).toEqual({ ok: false, error: 'harness dev 已存在。' });
  });

  it('harnessAddMcp 对未注册的 MCP 返回 ok:false 与提示', () => {
    expect(dispatch('harnessAddMcp', { name: 'dev', mcpName: 'missing' })).toEqual({
      ok: false,
      error: 'MCP 定义 missing 未注册，请先 mcp add。',
    });
  });

  it('harnessAddMcp 加入已注册的 MCP，重复加入不重复', () => {
    expect(dispatch('harnessAddMcp', { name: 'dev', mcpName: 'demo-search' }).ok).toBe(true);
    dispatch('harnessAddMcp', { name: 'dev', mcpName: 'demo-search' });
    const list = dispatch('harnessList').data;
    expect(list.harnesses.find((h: any) => h.name === 'dev').mcp).toEqual(['demo-search']);
  });

  it('harnessSetModel 与 harnessSetScene 修改已有 harness', () => {
    expect(dispatch('harnessSetModel', { name: 'dev', model: 'demo-model' }).ok).toBe(true);
    expect(dispatch('harnessSetScene', { name: 'dev', scene: 'work' }).ok).toBe(true);
    const h = dispatch('harnessList').data.harnesses.find((x: any) => x.name === 'dev');
    // scene-model（1.4 清单第 103–107 行，任务 7.4）：harness 并入场景后没有“绑定的场景”，setScene 为 deprecated（IPC 仍 ok），
    // list 的 scene 为场景自身（D12）
    expect(h).toEqual({ name: 'dev', scene: 'dev', mcp: ['demo-search'], model: 'demo-model' });
  });

  it('harnessSetModel 对不存在的 harness 返回 ok:false', () => {
    expect(dispatch('harnessSetModel', { name: 'nope', model: 'x' })).toEqual({ ok: false, error: 'harness nope 不存在。' });
  });

  it('harnessUse 对不存在的 harness 返回 error（外层 ok:false）', () => {
    expect(dispatch('harnessUse', { name: 'nope' })).toEqual({ ok: false, error: 'harness nope 不存在。' });
  });
});

describe('desktop API 特征：harnessUse', () => {
  it('dry-run 只返回步骤，不改配置，不写任何投影文件', () => {
    const before = dispatch('getState').data.activeScene;
    const r = dispatch('harnessUse', { name: 'dev', dryRun: true });
    expect(r.ok).toBe(true);
    // scene-model（1.4 清单第 124 行）：harness use dev 激活的是场景 dev；MCP 与模型按目标文件投影，合为一步
    expect(r.data.steps[0]).toEqual({ label: '切换场景', actions: ['[dry-run] 将切换到场景 dev'] });
    expect(r.data.steps.map((s: any) => s.label)).toEqual(['切换场景', '技能视图同步', 'MCP 与模型投影']);
    expect(dispatch('getState').data.activeHarness).toBeNull();
    expect(dispatch('getState').data.activeScene).toBe(before);
    expect(existsSync(join(sandbox, '.workbuddy', '.mcp.json'))).toBe(false);
  });

  it('实际运行设置 active_harness，并把 MCP 写入用户级 .mcp.json', () => {
    const r = dispatch('harnessUse', { name: 'dev' });
    expect(r.ok).toBe(true);
    expect(r.data.steps[0].actions).toEqual(['已切换到场景 dev（harness dev）']); // scene-model（1.4 清单第 134 行）：同上
    expect(dispatch('getState').data.activeHarness).toBe('dev');
    const mcp = JSON.parse(readFileSync(join(sandbox, '.workbuddy', '.mcp.json'), 'utf8'));
    expect(Object.keys(mcp.mcpServers)).toEqual(['demo-search']);
  });

  it('第一次投影目标文件不存在时没有备份，恢复时提示无备份', () => {
    const r = dispatch('harnessRestore', { name: 'dev' });
    expect(r.ok).toBe(true);
    expect(r.data.logs).toEqual(['harness dev 没有可恢复的投影备份。']);
  });

  it('再次投影时目标文件已存在，产生备份，恢复后得到备份内容', () => {
    dispatch('harnessUse', { name: 'dev' });
    const mcpPath = join(sandbox, '.workbuddy', '.mcp.json');
    expect(existsSync(mcpPath)).toBe(true);
    const r = dispatch('harnessRestore', { name: 'dev' });
    expect(r.ok).toBe(true);
    expect(r.data.logs.length).toBe(2);
    // scene-model（任务 7.4，1.4 清单外）：投影记录按目标文件排序（schema 2），恢复顺序随之变化，内容不变
    expect(r.data.logs).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^已恢复 .*\.mcp\.json <- .*\.mcp\.json\.bak\./),
        expect.stringMatching(/^已恢复 .*models\.json <- .*models\.json\.bak\./),
      ]),
    );
  });

  // scene-model（1.4 清单第 157–165 行）：harnessAdd orphan 新建场景 orphan（scene 参数忽略），harnessUse orphan 激活它：
  // 当前场景变为 orphan；activeHarness 由当前场景导出，orphan 没有 MCP 与模型，为 null（D12）
  it('harness 的 scene 参数被忽略：新建同名场景，harnessUse 切换到它，且没有警告', () => {
    dispatch('harnessAdd', { name: 'orphan', scene: 'no-such-scene' });
    const r = dispatch('harnessUse', { name: 'orphan' });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r.data)).not.toContain('⚠️');
    expect(r.data.steps[0].actions).toEqual(['已切换到场景 orphan（harness orphan）']);
    expect(dispatch('getState').data.activeHarness).toBeNull();
    expect(dispatch('getState').data.activeScene).toBe('orphan');
    dispatch('harnessUse', { name: 'dev' });
    expect(dispatch('getState').data.activeHarness).toBe('dev');
  });

  it('恢复前没有投影记录时返回 ok:false', () => {
    const r = dispatch('harnessRestore', { name: 'never-used' });
    expect(r).toEqual({ ok: false, error: '未找到 harness never-used 的投影记录。' });
  });
});

describe('desktop API 特征：sync 的 summary 与恢复分支', () => {
  it('dry-run 的 summary 带 （dry-run） 标记', () => {
    const r = dispatch('sync', { prune: false, dryRun: true });
    expect(r.data.summary).toMatch(/（dry-run）$/);
  });

  it('实际运行的 summary 不带标记', () => {
    const r = dispatch('sync', { prune: false, dryRun: false });
    expect(r.data.summary).not.toContain('（dry-run）');
    expect(r.data.summary).toMatch(/^已同步场景 /);
  });

  it('restore 分支的 summary 为“已从 … 恢复视图”', () => {
    const backup = join(sandbox, 'view-backup');
    mkdirSync(backup, { recursive: true });
    const r = dispatch('sync', { restore: backup });
    expect(r.ok).toBe(true);
    expect(r.data.summary).toBe(`已从 ${backup} 恢复视图`);
  });
});

describe('desktop API 特征：项目订阅', () => {
  it('addSkill（项目）写入 .skills.toml 并同步项目视图', () => {
    // scene-model（任务 7.4，1.4 清单外）：上面的 harnessUse dev 现在切换了当前场景（原来留在 work），项目视图同步当前场景，
    // 先切回 work 以保持本用例原意
    dispatch('setScene', { scene: 'work' });
    const r = dispatch('addSkill', { name: 'demo-alpha', project: true, scene: 'work', projectRoot: project });
    expect(r.ok).toBe(true);
    expect(r.data.logs).toEqual(['已添加 demo-alpha 到项目场景 work']);
    expect(readFileSync(join(project, '.skills.toml'), 'utf8')).toContain('demo-alpha');
    expect(existsSync(join(project, '.workbuddy', 'skills', 'demo-alpha'))).toBe(true);
  });

  it('removeSkill（项目）从 .skills.toml 移除并输出先日志后同步的结构', () => {
    const r = dispatch('removeSkill', { name: 'demo-alpha', project: true, scene: 'work', projectRoot: project });
    expect(r.ok).toBe(true);
    expect(r.data.logs).toEqual(['已从项目场景 work 移除 demo-alpha']);
    expect(r.data.sync.errors).toEqual([]);
    expect(readFileSync(join(project, '.skills.toml'), 'utf8')).not.toContain('demo-alpha');
  });

});

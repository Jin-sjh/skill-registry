// C0 特征测试：冻结全部内置与自定义 Agent 的 profile 字段，后续把 profile 改为由适配描述派生时，
// 输出必须逐字段不变（agent-adapter-sdk 任务 1.2）。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeDeep, normalizer } from './_norm.js';

let home: string;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'profiles-snap-'));
  for (const k of ['USERPROFILE', 'HOME']) saved[k] = process.env[k];
  process.env.USERPROFILE = home;
  process.env.HOME = home;
  vi.resetModules();
});
afterEach(() => {
  for (const k of Object.keys(saved)) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(home, { recursive: true, force: true });
  vi.resetModules();
});

const CUSTOM_TOML = `
[[agents]]
name = "MyAgent"
view_dir = "~/.my/skills"
project_view_name = ".my"
link_style = "contents"
mcp_project = ".mcp.json"
mcp_user = "~/.my/.mcp.json"
model_kind = "file"
model_shape = "claude-settings"
model_path = ".my/settings.json"
model_file = "~/.my/settings.json"
model_field = "model"
aliases = ["my"]

[[agents]]
name = "codex"
view_dir = "~/.codex-override/skills"
`;

describe('profile 字段快照', () => {
  it('内置 Agent（无 agents.toml）', async () => {
    const { allProfiles, builtinAgentNames, resolveProfile } = await loadProfiles();
    const norm = normalizer({ '<HOME>': home });
    expect(normalizeDeep({ order: builtinAgentNames(), profiles: allProfiles() }, norm)).toMatchSnapshot();
    // 别名与大小写解析
    expect(resolveProfile('CLAUDE').name).toBe('claude-code');
    // 未知名走模板推导
    expect(normalizeDeep(resolveProfile('Foo'), norm)).toMatchSnapshot();
  });

  it('含自定义与同名覆盖的 agents.toml', async () => {
    mkdirSync(join(home, '.config', 'skills'), { recursive: true });
    writeFileSync(join(home, '.config', 'skills', 'agents.toml'), CUSTOM_TOML);
    const { allProfiles, builtinAgentNames, resolveProfile } = await loadProfiles();
    const norm = normalizer({ '<HOME>': home });
    expect(normalizeDeep({ order: builtinAgentNames(), profiles: allProfiles() }, norm)).toMatchSnapshot();
    expect(resolveProfile('my').name).toBe('MyAgent');
    expect(normalizeDeep(resolveProfile('codex'), norm).viewDir).toBe('<HOME>/.codex-override/skills');
  });
});

// 旧 profiles.ts 的三个函数，改为显式 home 的等价调用
async function loadProfiles() {
  const { profileFor } = await import('../src/adapters/load.js');
  const { builtinOrder, knownProfiles } = await import('../src/agents/resolve.js');
  return {
    allProfiles: () => knownProfiles(home),
    builtinAgentNames: () => builtinOrder(),
    resolveProfile: (n: string) => profileFor(n, home),
  };
}

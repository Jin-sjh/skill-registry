// scene-model C0：多 Agent 旧配置夹具（迁移的输入）。
//
// 夹具用代码构造而不是静态文件：harness.lock 与投影文件里记录的是绝对路径，必须在各自的沙箱主目录下生成。
// 旧配置一律用改动前的 saveConfig / saveProjectConfig 写出，投影一律经命令行的 harness use 产生，
// 所以夹具反映的就是旧代码在真实使用中会留下的状态。每个夹具覆盖的规则见同目录 README.md。
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { format } from 'node:util';
import { vi } from 'vitest';
import { runCli } from '../../../src/cli/entry.js';
import { defaultConfig, saveConfig, saveProjectConfig } from '../../../src/config.js';
import type { SkillsConfig } from '../../../src/config.js';
import { buildContext } from '../../../src/sdk/context.js';
import type { MCPDefinition } from '../../../src/types.js';

export const FIXTURES = [
  'basic',
  'multi-same',
  'multi-diff',
  'harness',
  'harness-dangling',
  'active-missing',
  'mcp-conflict',
  'strict',
  'no-share',
  'unconfigured',
  'project',
  'baseline-final',
] as const;
export type FixtureName = (typeof FIXTURES)[number];

export interface Fixture {
  name: FixtureName;
  home: string;
  project: string; // 项目根（含 .git；只有 project 与 baseline-final 夹具有 .skills.toml）
  agents: string[]; // 参与迁移的 Agent：检测到的，加上有配置文件的
}

// 四个用户目录变量指向沙箱，三个 Agent 配置目录变量清空。
export function sandboxEnv(home: string, agent?: string): Record<string, string | undefined> {
  return {
    USERPROFILE: home,
    HOME: home,
    APPDATA: join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: join(home, 'AppData', 'Local'),
    CODEX_HOME: undefined,
    CLAUDE_CONFIG_DIR: undefined,
    CODEBUDDY_CONFIG_DIR: undefined,
    SKILLS_AGENT: agent,
  };
}

export function writeSkill(dir: string, name: string, version: string, dependsOn: string[] = []): void {
  mkdirSync(dir, { recursive: true });
  const deps = dependsOn.length ? `depends_on: [${dependsOn.join(', ')}]\n` : '';
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\nversion: ${version}\ndescription: fixture\n${deps}---\n\n# ${name}\n`, 'utf8');
}

const shared = (home: string, name: string, version: string): void =>
  writeSkill(join(home, '.skills-registry', name, version), name, version);

// 命令行在进程内运行，输出丢弃；返回退出码（夹具构造失败时抛错）。
export function cliAs(home: string, cwd: string, agent: string, args: string[]): string {
  const lines: string[] = [];
  const push = (...a: unknown[]): void => void lines.push(format(...a));
  const logSpy = vi.spyOn(console, 'log').mockImplementation(push);
  const errSpy = vi.spyOn(console, 'error').mockImplementation(push);
  try {
    // 夹具是迁移前的旧配置：用内部的旧写入模式构造（任务 7.8 打开自动迁移之后）
    const code = runCli(args, { home, cwd, env: { ...sandboxEnv(home, agent), SKILLS_LEGACY_WRITES: '1' } });
    if (code !== 0) throw new Error(`夹具命令失败（${agent}）: skills ${args.join(' ')}\n${lines.join('\n')}`);
  } finally {
    logSpy.mockRestore();
    errSpy.mockRestore();
  }
  return lines.join('\n');
}

const ctxOf = (home: string, agent: string, projectRoot?: string) => buildContext({ agent, home, env: sandboxEnv(home, agent), projectRoot });

// 让 Agent 被检测到：建出视图目录的上级（与检测判据相同）。
function detect(home: string, agent: string): void {
  mkdirSync(ctxOf(home, agent).paths.viewDir, { recursive: true });
}

function config(home: string, agent: string, patch: Partial<SkillsConfig>): void {
  const cfg: SkillsConfig = { ...defaultConfig(), ...patch };
  saveConfig(cfg, ctxOf(home, agent).paths.configFile);
}

const scenes = (s: Record<string, string[]>): SkillsConfig['scenes'] =>
  Object.fromEntries(Object.entries(s).map(([k, v]) => [k, { global: v }]));

const stdio = (name: string, command: string, args: string[] = []): MCPDefinition => ({ name, type: 'stdio', command, args });

function baselineFinal(home: string, proj: string): void {
  // 与 capture.sh 的命令序列相同（test/legacy-output.test.ts），以 workbuddy 运行。
  shared(home, 'demo-alpha', '1.0.0');
  shared(home, 'demo-alpha', '1.2.0');
  shared(home, 'demo-beta', '0.1.0');
  const steps: string[][] = [
    ['add', 'demo-alpha', '--scene', 'work'],
    ['add', 'demo-beta', '--scene', 'work'],
    ['use', 'work'],
    ['mcp', 'add', 'demo-search', '--type', 'stdio', '--command', 'npx', '--args', '-y,mcp-search'],
    ['harness', 'add', 'dev', '--scene', 'work'],
    ['harness', 'add-mcp', 'dev', '--mcp', 'demo-search'],
    ['harness', 'use', 'dev'],
    ['harness', 'use', 'dev'],
    ['harness', 'restore', 'dev'],
    ['remove', 'demo-beta', '--scene', 'work'],
    ['harness', 'add', 'orphan', '--scene', 'no-such-scene'],
    ['harness', 'use', 'orphan'],
    ['@rm-projections'],
    ['harness', 'use', 'dev'],
    ['add', 'demo-alpha', '--project', '--scene', 'work'],
    ['remove', 'demo-alpha', '--project', '--scene', 'work'],
  ];
  for (const step of steps) {
    if (step[0] === '@rm-projections') {
      rmSync(join(home, '.workbuddy', '.mcp.json'), { force: true });
      rmSync(join(home, '.workbuddy', 'models.json'), { force: true });
      continue;
    }
    cliAs(home, proj, 'workbuddy', step);
  }
}

// 在 home 下构造夹具（home 须为空目录）。
export function buildFixture(name: FixtureName, home: string): Fixture {
  const project = join(home, 'proj');
  mkdirSync(join(project, '.git'), { recursive: true });
  const fx = (agents: string[]): Fixture => ({ name, home, project, agents });
  shared(home, 'demo-alpha', '1.0.0');
  shared(home, 'demo-beta', '1.0.0');
  shared(home, 'demo-gamma', '1.0.0');

  switch (name) {
    case 'basic': {
      // 单 Agent，宽松模式，general 为空（= 全部技能）。
      detect(home, 'workbuddy');
      config(home, 'workbuddy', {});
      cliAs(home, home, 'workbuddy', ['sync']);
      return fx(['workbuddy']);
    }
    case 'multi-same': {
      // 三个 Agent 的同名场景内容相同（应合并为一份共享定义）。
      for (const a of ['workbuddy', 'claude-code', 'codex']) {
        detect(home, a);
        config(home, a, { active_scene: 'work', scenes: scenes({ general: [], work: ['demo-alpha', 'demo-beta'] }) });
        cliAs(home, home, a, ['sync']);
      }
      return fx(['workbuddy', 'claude-code', 'codex']);
    }
    case 'multi-diff': {
      // 同名场景内容不同：workbuddy 先出现，成为共享定义；其余写成覆盖。codex 当前在空的 general 上。
      for (const a of ['workbuddy', 'claude-code', 'codex']) detect(home, a);
      config(home, 'workbuddy', { active_scene: 'work', scenes: scenes({ general: [], work: ['demo-alpha', 'demo-beta'] }) });
      config(home, 'claude-code', { active_scene: 'work', scenes: scenes({ general: [], work: ['demo-alpha'] }) });
      config(home, 'codex', { active_scene: 'general', scenes: scenes({ general: [], work: ['demo-beta', 'demo-gamma'] }) });
      for (const a of ['workbuddy', 'claude-code', 'codex']) cliAs(home, home, a, ['sync']);
      return fx(['workbuddy', 'claude-code', 'codex']);
    }
    case 'harness': {
      // harness dev 与已有场景 dev 同名但技能不同（应改名 dev-harness）；harness review 不与场景同名。
      detect(home, 'claude-code');
      config(home, 'claude-code', {
        active_scene: 'work',
        scenes: scenes({ general: [], work: ['demo-alpha'], dev: ['demo-beta'] }),
        mcp: { search: stdio('search', 'npx', ['-y', 'mcp-search']) },
        harnesses: {
          dev: { scene: 'work', mcp: ['search'], model: 'opus' },
          review: { scene: 'work', mcp: ['search'] },
        },
      });
      cliAs(home, home, 'claude-code', ['harness', 'use', 'dev']);
      return fx(['claude-code']);
    }
    case 'harness-dangling': {
      // workbuddy：harness orphan 引用不存在的场景，harness use orphan 只记 active_harness、不切场景（基线第 20、21 条）。
      // claude-code：active_harness 指向已删除的 harness。
      detect(home, 'workbuddy');
      detect(home, 'claude-code');
      config(home, 'workbuddy', {
        active_scene: 'work',
        scenes: scenes({ general: [], work: ['demo-alpha'] }),
        mcp: { search: stdio('search', 'npx') },
        harnesses: { dev: { scene: 'work', mcp: ['search'] }, orphan: { scene: 'no-such-scene', mcp: ['search'] } },
      });
      cliAs(home, home, 'workbuddy', ['harness', 'use', 'dev']);
      cliAs(home, home, 'workbuddy', ['harness', 'use', 'orphan']);
      config(home, 'claude-code', { active_scene: 'work', active_harness: 'gone', scenes: scenes({ general: [], work: ['demo-beta'] }) });
      cliAs(home, home, 'claude-code', ['sync']);
      return fx(['workbuddy', 'claude-code']);
    }
    case 'active-missing': {
      // active_scene 指向已删除的场景：旧解析得到空订阅，宽松模式下等于全部技能。
      detect(home, 'workbuddy');
      config(home, 'workbuddy', { active_scene: 'deleted', scenes: scenes({ general: ['demo-alpha'] }) });
      cliAs(home, home, 'workbuddy', ['sync']);
      return fx(['workbuddy']);
    }
    case 'mcp-conflict': {
      // 两个 Agent 都有名为 search、命令不同的 MCP 定义，并各自投影过。
      detect(home, 'workbuddy');
      detect(home, 'claude-code');
      config(home, 'workbuddy', { mcp: { search: stdio('search', 'npx') }, harnesses: { h: { scene: 'general', mcp: ['search'] } } });
      config(home, 'claude-code', { mcp: { search: stdio('search', 'uvx') }, harnesses: { h: { scene: 'general', mcp: ['search'] } } });
      cliAs(home, home, 'workbuddy', ['harness', 'use', 'h']);
      cliAs(home, home, 'claude-code', ['harness', 'use', 'h']);
      return fx(['workbuddy', 'claude-code']);
    }
    case 'strict': {
      // 严格模式下空订阅仍为空（展开规则不适用）。
      detect(home, 'workbuddy');
      config(home, 'workbuddy', { mode: 'strict', scenes: scenes({ general: [], work: ['demo-alpha'] }) });
      cliAs(home, home, 'workbuddy', ['sync']);
      return fx(['workbuddy']);
    }
    case 'no-share': {
      // codex 不共享注册表：展开按它自己的注册表；它的技能不影响共享注册表的孤立判断。
      detect(home, 'workbuddy');
      detect(home, 'codex');
      config(home, 'workbuddy', { scenes: scenes({ general: ['demo-alpha'] }) });
      config(home, 'codex', { share_registry: false });
      const own = ctxOf(home, 'codex').paths.registryDir;
      writeSkill(join(own, 'demo-delta', '1.0.0'), 'demo-delta', '1.0.0');
      cliAs(home, home, 'workbuddy', ['sync']);
      cliAs(home, home, 'codex', ['sync']);
      return fx(['workbuddy', 'codex']);
    }
    case 'unconfigured': {
      // claude-code 被检测到但从没配置过：按默认配置解析，宽松模式空 general = 全部技能。
      detect(home, 'workbuddy');
      detect(home, 'claude-code');
      config(home, 'workbuddy', { active_scene: 'work', scenes: scenes({ general: [], work: ['demo-alpha'] }) });
      cliAs(home, home, 'workbuddy', ['sync']);
      cliAs(home, home, 'claude-code', ['sync']);
      rmSync(ctxOf(home, 'claude-code').paths.configFile, { force: true }); // sync 不写配置；保险起见确认不存在
      return fx(['workbuddy', 'claude-code']);
    }
    case 'project': {
      // 项目 .skills.toml 以场景名为键：work 追加 demo-beta，other 追加 demo-gamma。
      detect(home, 'claude-code');
      config(home, 'claude-code', { active_scene: 'work', scenes: scenes({ general: [], work: ['demo-alpha'], other: [] }) });
      saveProjectConfig(project, {
        inherit_global: true,
        scenes: { work: { project: ['demo-beta'] }, other: { project: ['demo-gamma'] } },
      });
      cliAs(home, project, 'claude-code', ['sync']);
      return fx(['claude-code']);
    }
    case 'baseline-final': {
      rmSync(join(home, '.skills-registry'), { recursive: true, force: true });
      detect(home, 'workbuddy');
      baselineFinal(home, project);
      return fx(['workbuddy']);
    }
  }
}

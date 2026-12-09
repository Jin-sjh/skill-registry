// Agent 检测、启动取值与记住的选择（桌面端用）。
//
// 硬约束：本模块的全部传递依赖只能是 profiles.ts 与 Node 内置模块，
// 不得 import agent.ts / config.ts / api.ts / index.ts 或任何会引入它们的模块，
// 否则 Agent 会在 main.ts 完成选择之前就被固定（见 test/service-agents-boundary.test.ts）。

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { AgentProfile } from '../profiles.js';

export type AgentSource = 'explicit' | 'remembered' | 'detected' | 'default';

export interface StartupResolution {
  name: string;
  source: AgentSource;
}

export interface AgentEntry {
  name: string;
  installed: boolean;
  current: boolean;
}

export interface DetectDeps {
  exists?: (path: string) => boolean;
  home?: string;
}

export const DEFAULT_AGENT = 'workbuddy';

// 与 agent.ts 的 --agent 解析规则一致；agent.ts 有加载副作用无法共享，由边界测试保证两处一致。
// 环境变量 SKILLS_AGENT 等于 SKILLS_AGENT_BY_APP（应用自己写下的）时不算显式，避免重启后「自锁」。
export function explicitAgent(
  argv: readonly string[],
  env: Record<string, string | undefined>,
): string | undefined {
  const args = argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    // 与 agent.ts 一致：第一个 --agent 决定结果；值缺失或为空时视为没有参数，继续看环境变量。
    if (a === '--agent') return args[i + 1] || fromEnv(env);
    if (a.startsWith('--agent=')) return a.slice('--agent='.length) || fromEnv(env);
  }
  return fromEnv(env);
}

function fromEnv(env: Record<string, string | undefined>): string | undefined {
  const v = env.SKILLS_AGENT;
  return v && v !== env.SKILLS_AGENT_BY_APP ? v : undefined;
}

// 只调用 exists，不创建、不读取目录内容。
export function isInstalled(profile: AgentProfile, deps: DetectDeps = {}): boolean {
  const exists = deps.exists ?? existsSync;
  const home = deps.home ?? homedir();
  const parent = dirname(profile.viewDir);
  // 上级是主目录或磁盘根目录时，上级一定存在，改查视图目录自身；Windows 上路径比较不区分大小写。
  const norm = (p: string) => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
  const isRoot = dirname(parent) === parent;
  const target = isRoot || norm(parent) === norm(home) ? profile.viewDir : parent;
  return exists(target);
}

function safeInstalled(profile: AgentProfile, deps: DetectDeps): boolean {
  try {
    return isInstalled(profile, deps);
  } catch {
    return false;
  }
}

export function listAgents(
  profiles: readonly AgentProfile[],
  currentName: string,
  deps: DetectDeps = {},
): AgentEntry[] {
  const list: AgentEntry[] = profiles.map((p) => ({
    name: p.name,
    installed: safeInstalled(p, deps),
    current: p.name === currentName,
  }));
  if (!list.some((a) => a.current)) {
    // 启动 Agent 不在名单里（模板兜底的未知名）：追加，保证恰有一个当前项。
    list.push({
      name: currentName,
      installed: safeInstalled(
        {
          name: currentName,
          registryDir: '',
          viewDir: join(deps.home ?? homedir(), `.${currentName}`, 'skills'),
          configDir: '',
          projectViewName: `.${currentName}`,
          skillMarker: 'SKILL.md',
          viewFormat: 'native',
          linkStyle: 'dir',
          aliases: [],
        },
        deps,
      ),
      current: true,
    });
  }
  return list;
}

// 读：不存在、损坏、非字符串、不在名单，一律视为没有。
export function readChoice(file: string, knownNames: readonly string[]): string | undefined {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    const name = (parsed as { agent?: unknown } | null)?.agent;
    return typeof name === 'string' && knownNames.includes(name) ? name : undefined;
  } catch {
    return undefined;
  }
}

// 写：同目录临时文件 + rename；失败时清理临时文件并抛出。
export function writeChoice(file: string, name: string): void {
  const dir = dirname(file);
  const tmp = join(dir, `.agent-choice.${process.pid}.${Date.now()}.tmp`);
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(tmp, JSON.stringify({ agent: name }) + '\n', 'utf8');
    renameSync(tmp, file);
  } catch (e) {
    try {
      rmSync(tmp, { force: true });
    } catch {
      /* 忽略清理失败 */
    }
    throw e;
  }
}

export interface ResolveOptions {
  argv: readonly string[];
  env: Record<string, string | undefined>;
  choiceFile: string;
  profiles: readonly AgentProfile[];
  builtinOrder: readonly string[];
  deps?: DetectDeps;
}

// 默认顺序：内置顺序（用户覆盖同名内置时保持内置位置），其后是用户自定义。
export function orderedProfiles(profiles: readonly AgentProfile[], builtinOrder: readonly string[]): AgentProfile[] {
  const byName = new Map(profiles.map((p) => [p.name, p]));
  const builtin = builtinOrder.map((n) => byName.get(n)).filter((p): p is AgentProfile => Boolean(p));
  const rest = profiles.filter((p) => !builtinOrder.includes(p.name));
  return [...builtin, ...rest];
}

// 取值顺序：显式 > 记住的选择 > 第一个已检测到 > workbuddy。
export function resolveStartupAgent(opts: ResolveOptions): StartupResolution {
  const explicit = explicitAgent(opts.argv, opts.env);
  if (explicit) return { name: explicit, source: 'explicit' };

  const remembered = readChoice(
    opts.choiceFile,
    opts.profiles.map((p) => p.name),
  );
  if (remembered) return { name: remembered, source: 'remembered' };

  const detected = orderedProfiles(opts.profiles, opts.builtinOrder).find((p) =>
    safeInstalled(p, opts.deps ?? {}),
  );
  if (detected) return { name: detected.name, source: 'detected' };

  return { name: DEFAULT_AGENT, source: 'default' };
}

// 单例状态：由 main.ts 在启动时设置，api.ts 读取。
let startupResolution: StartupResolution | undefined;
let choiceFilePath: string | undefined;

export function setStartupResolution(res: StartupResolution | undefined): void {
  startupResolution = res;
}
export function getStartupResolution(): StartupResolution | undefined {
  return startupResolution;
}
export function setChoiceFile(path: string | undefined): void {
  choiceFilePath = path;
}
export function getChoiceFile(): string | undefined {
  return choiceFilePath;
}

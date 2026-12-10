// AgentContext：把“进程级常量”改为“按实例的上下文”（design D1）。
//
// buildContext 是纯函数：只读取传入的参数（缺省时才读 process.env / os.homedir / process.platform），
// 不读 process.cwd()，不读取任何会改变路径的环境变量（CODEX_HOME / CLAUDE_CONFIG_DIR /
// CODEBUDDY_CONFIG_DIR 只在 agent.info() 里作告警，由后续任务实现）。
// 本文件不得 import config.ts / agent.ts / profiles.ts（避免把 Agent 在选择之前固定）。

import { homedir } from 'node:os';
import { join } from 'node:path';
import { agentsTomlPath, resolveAdapter, toLegacyProfile } from '../adapters/load.js';
import type { AgentAdapter, AgentProfile } from '../adapters/schema.js';

export interface AgentPaths {
  configDir: string;
  configFile: string; // <configDir>/config.toml
  lockFile: string; // <configDir>/.skills.lock
  harnessLockFile: string; // <configDir>/harness.lock
  viewDir: string; // 全局视图目录
  registryDir: string; // 专属 registry（share_registry=false 时使用）
  sharedRegistryDir: string; // <home>/.skills-registry
  agentsToml: string;
  projectViewName: string;
  skillMarker: string;
}

export interface AgentContext {
  adapter: AgentAdapter; // 解析后的描述（用户 > 内置 > 模板）
  // 由描述派生的旧形态，供尚未改造的低层模块过渡使用
  profile: AgentProfile;
  home: string;
  env: Record<string, string | undefined>;
  platform: NodeJS.Platform;
  projectRoot?: string; // 调用方显式给出；不从 cwd 推断
  paths: AgentPaths;
}

export interface BuildContextOptions {
  agent: string;
  projectRoot?: string;
  home?: string;
  env?: Record<string, string | undefined>;
  platform?: NodeJS.Platform;
}

export function buildContext(opts: BuildContextOptions): AgentContext {
  const home = opts.home ?? homedir();
  const env = opts.env ?? { ...process.env };
  const platform = opts.platform ?? process.platform;
  const adapter = resolveAdapter(opts.agent, home);
  const profile = toLegacyProfile(adapter, home);
  const configDir = profile.configDir;
  return {
    adapter,
    profile,
    home,
    env,
    platform,
    projectRoot: opts.projectRoot,
    paths: {
      configDir,
      configFile: join(configDir, 'config.toml'),
      lockFile: join(configDir, '.skills.lock'),
      harnessLockFile: join(configDir, 'harness.lock'),
      viewDir: profile.viewDir,
      registryDir: profile.registryDir,
      sharedRegistryDir: join(home, '.skills-registry'),
      agentsToml: agentsTomlPath(home),
      projectViewName: profile.projectViewName,
      skillMarker: profile.skillMarker,
    },
  };
}

// 共用同一注册表的 Agent 汇总（registry-foundation design D7、D11）。
// 卸载前的订阅检查、list、why、store orphans 都要回答“这个版本被谁用着”，而注册表默认由全部 Agent 共用，
// 只看当前 Agent 的配置会漏掉别的 Agent。这里把这些 Agent 的配置、各场景的解析结果与视图目录一次算出。
// 只读，不写任何文件。其他项目的 .skills.toml 无法枚举，只计入当前项目。
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { allAdapters, toLegacyProfile } from '../adapters/load.js';
import { loadProjectConfig, projectConfigPath, projectViewDir, resolveRegistryDir } from '../config.js';
import { loadLegacyView } from '../scenes/agent-config.js';
import type { SkillsConfig } from '../config.js';
import { listSkills } from '../registry.js';
import { resolveContext } from '../resolver.js';
import type { AgentContext } from '../sdk/context.js';
import type { ResolvedSkill, SkillMeta } from '../types.js';
import { hasProjectConfig, readConfig, registryDirOf } from './context.js';

export interface SharedScene {
  scene: string;
  subscriptions: string[]; // 配置里写的订阅列表（为空且宽松模式时选中全部技能）
  skills: ResolvedSkill[]; // 该场景会选中的版本
}

export interface SharedAgent {
  name: string; // 规范名
  current: boolean;
  configFile: string;
  config: SkillsConfig;
  viewDir: string; // 全局视图
  marker: string; // 受管技能的标记文件名
  projectViewDir?: string; // 有项目根时：该 Agent 在当前项目里的视图
  scenes: SharedScene[]; // 全部全局场景
}

export interface SharedProject {
  root: string;
  configFile: string;
  scenes: SharedScene[]; // .skills.toml 的全部场景
}

export interface SharedView {
  registry: string;
  skills: SkillMeta[]; // 注册表里的全部版本
  agents: SharedAgent[]; // 当前 Agent 在前
  project?: SharedProject; // 当前项目有 .skills.toml 时
}

export function sharedAgents(ctx: AgentContext): SharedView {
  const cfg = readConfig(ctx);
  const registry = registryDirOf(ctx, cfg);
  const skills = listSkills(registry);
  const root = ctx.projectRoot;
  const same = (a: string, b: string): boolean =>
    ctx.platform === 'win32' ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b);

  const agent = (
    name: string,
    current: boolean,
    configFile: string,
    config: SkillsConfig,
    viewDir: string,
    viewName: string,
    marker: string,
  ): SharedAgent => ({
    name,
    current,
    configFile,
    config,
    viewDir,
    marker,
    projectViewDir: root ? projectViewDir(root, viewName) : undefined,
    scenes: Object.entries(config.scenes).map(([scene, s]) => ({
      scene,
      subscriptions: s.global,
      skills: resolveContext(s.global, [], config.mode, skills).globalSkills,
    })),
  });

  // 当前 Agent 总是计入（没有配置时按默认配置）；ctx.adapter.name 已是规范名
  const agents: SharedAgent[] = [
    agent(ctx.adapter.name, true, ctx.paths.configFile, cfg, ctx.paths.viewDir, ctx.paths.projectViewName, ctx.paths.skillMarker),
  ];
  const seen = new Set([ctx.paths.configFile]);
  for (const adapter of allAdapters(ctx.home)) {
    if (adapter.name === ctx.adapter.name) continue;
    const profile = toLegacyProfile(adapter, ctx.home);
    const configFile = join(profile.configDir, 'config.toml');
    if (seen.has(configFile) || !existsSync(configFile)) continue;
    seen.add(configFile);
    const other = loadLegacyView(ctx.home, configFile);
    const otherRegistry = resolveRegistryDir(
      { registryDir: profile.registryDir, sharedRegistryDir: ctx.paths.sharedRegistryDir },
      other,
    );
    if (!same(otherRegistry, registry)) continue;
    agents.push(agent(adapter.name, false, configFile, other, profile.viewDir, profile.projectViewName, profile.skillMarker));
  }

  let project: SharedProject | undefined;
  if (hasProjectConfig(root)) {
    const projectCfg = loadProjectConfig(root);
    project = {
      root,
      configFile: projectConfigPath(root),
      scenes: Object.entries(projectCfg.scenes).map(([scene, s]) => ({
        scene,
        subscriptions: s.project,
        skills: resolveContext([], s.project, cfg.mode, skills).projectSkills,
      })),
    };
  }
  return { registry, skills, agents, project };
}

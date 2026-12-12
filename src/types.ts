export type Mode = 'lenient' | 'strict';
// auto：按适配描述的顺序尝试（C5）；旧版本读到 auto 时按 symlink 处理
export type LinkMode = 'symlink' | 'copy' | 'auto';
export type MCPType = 'stdio' | 'remote';

// MCP server 定义（集中注册，可被多个 harness 复用）
export interface MCPDefinition {
  name: string;
  type: MCPType;
  command?: string; // stdio 必填
  args?: string[];
  env?: Record<string, string>;
  url?: string; // remote 必填
  headers?: Record<string, string>;
  description?: string;
}

// harness 环境预设：引用 scene（技能订阅）+ 启用 MCP + 期望模型
export interface HarnessConfig {
  scene: string;
  mcp: string[];
  model?: string;
}

// harness 投影 lock：记录上次投影的目标/备份路径与受管 MCP server 名集合，
// 用于「合并重建」（只移除本次 harness 管理过的 server）与「回滚」（restore 备份）。
export interface HarnessLock {
  schema: string;
  harness: string;
  scene?: string;
  projectRoot?: string;
  mcpFile?: string;
  mcpBackup?: string;
  managedMcp: string[]; // 上次由 harness 投影管理的 server 名
  mcpDigest?: string; // 投影时写入的受管 MCP 条目的摘要（用于检出外部改动）
  modelFile?: string;
  modelBackup?: string;
  model?: string;
  modelDigest?: string; // 投影时写入的模型字段的摘要
}

export interface Frontmatter {
  name?: string;
  description?: string;
  version?: string;
  agent_created?: boolean;
  allowed_tools?: string[];
  depends_on?: string[];
  [k: string]: unknown;
}

// 注册表中的技能元数据（真源）
export interface SkillMeta {
  name: string;
  version: string;
  dir: string; // registry/<name>/<version>
  dependsOn: string[]; // ["name@range", ...]
  frontmatter: Frontmatter;
}

// resolver 解析出的技能（已选定版本）
export type Scope = 'global' | 'project';

export interface ResolvedSkill {
  name: string;
  version: string;
  dir: string;
  dependsOn: string[];
  scope?: Scope;
  sourceConfig?: string;
}

export interface LockEntry {
  name: string;
  version: string;
  hash: string;
  scene: string;
  scope?: Scope;
  sourceConfig?: string;
}

export interface LockFile {
  schema: string;
  scene: string;
  mode: Mode;
  scope?: Scope;
  projectRoot?: string;
  skills: LockEntry[];
}

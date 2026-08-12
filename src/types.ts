export type Mode = 'lenient' | 'strict';
export type LinkMode = 'symlink' | 'copy';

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

// Agent 适配描述的类型（纯类型，无运行时代码，不依赖任何本项目模块）。
//
// 本文件同时是 AgentProfile 等“旧形态”类型的定义处（profiles.ts 已在 C6 删除），
// adapters/* 与 agents/resolve.ts 直接从这里取类型（见 test/agent-resolve-boundary.test.ts）。

export type ViewFormat = 'native' | 'projection' | 'concat';

// MCP 配置文件路径约定（相对项目根或绝对/~ 路径）
export interface McpConfigPaths {
  project: string; // 项目级，如 '.mcp.json'
  user: string; // 用户级，如 '~/.codebuddy/.mcp.json'
}

// 模型配置的结构形态（决定 harness.ts 中投影器的写入方式）
export type ModelConfigShape =
  | 'codebuddy-models' // models.json：models 数组 + availableModels 收窄
  | 'claude-settings' // settings.json：顶层 model 字段（单值覆盖）
  | 'codex-toml' // Codex config.toml：顶层 model（scene-model 任务 5.4，经 TOML 区段编辑器写入）
  | 'none';

export interface ModelConfig {
  kind: 'file' | 'ui-only'; // file=可写配置；ui-only=仅提示 UI 选择
  shape?: ModelConfigShape; // kind=file 时指定结构
  path?: string; // 项目级配置路径（相对项目根）
  filePath?: string; // 用户级配置路径（绝对或 ~）
  field?: string; // 模型字段名提示（如 'model'）
}

export interface AgentProfile {
  name: string; // claude-code, codex, gemini, trae, copilot...
  registryDir: string; // 真源目录（share_registry=false 时的专属 registry）
  viewDir: string; // 全局视图目录
  configDir: string; // 配置文件目录（含 config.toml 与 lock）
  projectViewName: string; // 项目视图目录名（如 .claude, .codex, .trae）
  skillMarker: string; // 受管技能判定文件，默认 "SKILL.md"
  viewFormat: ViewFormat; // 物化策略
  // 目录级 symlink 的落地方式：
  //  - 'dir'：整个技能目录 symlink（pnpm 式，要求消费方跟随目录 symlink）
  //  - 'contents'：真实目录 + 内部分文件 symlink（兼容不跟随目录 symlink 的工具，如 Claude Code）
  linkStyle: 'dir' | 'contents';
  aliases: string[]; // 如 "claude" -> "claude-code"
  mcpConfigPaths?: McpConfigPaths; // MCP 配置文件路径约定（harness 投影目标）
  modelConfig?: ModelConfig; // 模型配置约定（harness 投影目标）
}

// ---- 适配描述 ----

// 证据等级。规则：只有 verified / documented / source 的取值可以驱动默认行为；
// secondary 与 unverified 只在 Agent 信息里显示“待复核 / 待验证”；absent 表示该 Agent 没有此能力。
export type EvidenceLevel = 'verified' | 'documented' | 'source' | 'secondary' | 'unverified' | 'absent';

export interface Evidence {
  level: EvidenceLevel;
  source: string; // URL、调研原文的位置或“现有代码”
  note?: string;
}

// 适配描述里可声明的“面”。每个已声明的面必须有一条证据。
export type Surface = 'detect' | 'skills' | 'link' | 'mcp' | 'model' | 'instructions' | 'env' | 'homeEnv';

export type LinkKind = 'symlink' | 'junction' | 'copy';

export interface AgentAdapter {
  name: string;
  aliases: string[];
  displayName: string;
  // 本工具自己的存储位置（带 ~ 的写法，由 load.ts 按 home 展开）
  paths: { registryDir: string; configDir: string };
  // 检测依据：dirs 缺省时由技能视图目录推导（沿用 desktop-agent-selection 的规则）；
  // executables 只产生“可执行文件是否找到”的证据，不改变“已检测到”的结果，也不执行任何程序。
  detect: { dirs?: string[]; executables: string[] };
  skills: {
    user: string; // 全局技能目录
    projectViewName: string; // 项目视图目录名，如 .claude
    marker: string;
    viewFormat: ViewFormat;
    link: {
      style: 'dir' | 'contents';
      // 仅 link=auto 使用（C5）；键为平台名或 'default'
      auto: Partial<Record<string, LinkKind[]>>;
    };
    alternatives?: string[]; // 该 Agent 也扫描的其他位置，仅声明，不启用
  };
  mcp?: {
    user: string;
    project: string;
    format: 'json' | 'jsonc' | 'toml' | 'yaml';
    rootKey?: string;
    userCandidates?: string[];
    projectCandidates?: string[];
    // json = JSON 写入；toml = Codex 的 TOML 区段编辑器（scene-model 任务 5.4）；none = 只声明、不写入
    writer: 'json' | 'toml' | 'none';
  };
  model?: {
    kind: 'file' | 'ui-only' | 'none';
    shape?: ModelConfigShape;
    project?: string;
    user?: string;
    field?: string;
  };
  // 以下三项本变更只声明、无消费者
  instructions?: { user: string[]; project: string[] };
  env?: { file: string[]; key: string };
  homeEnv?: { name: string };
  evidence: Partial<Record<Surface, Evidence>>;
  extra?: Record<string, unknown>;
}

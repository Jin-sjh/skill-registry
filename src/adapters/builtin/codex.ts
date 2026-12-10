import type { AgentAdapter } from '../schema.js';

const R = '.viberigor/changes/agent-adapter-sdk/source/research-codex.md';

// 现有取值（~/.codex/skills、linkStyle=contents、不配置 MCP/模型投影）保持不变（design D7）。
export const codex: AgentAdapter = {
  name: 'codex',
  aliases: [],
  displayName: 'Codex',
  paths: { registryDir: '~/.codex/skills-registry', configDir: '~/.config/skills-codex' },
  detect: { dirs: ['~/.codex'], executables: ['codex'] },
  skills: {
    user: '~/.codex/skills',
    projectViewName: '.codex',
    marker: 'SKILL.md',
    viewFormat: 'native',
    // 不含 junction：调研建议首版优先复制而非 junction 兜底
    link: { style: 'contents', auto: { win32: ['symlink', 'copy'], default: ['symlink', 'copy'] } },
    alternatives: ['~/.agents/skills'],
  },
  mcp: { user: '~/.codex/config.toml', project: '.codex/config.toml', format: 'toml', rootKey: 'mcp_servers', writer: 'none' },
  model: { kind: 'none', field: 'model', user: '~/.codex/config.toml' },
  instructions: {
    user: ['~/.codex/AGENTS.override.md', '~/.codex/AGENTS.md'],
    project: ['AGENTS.override.md', 'AGENTS.md'],
  },
  homeEnv: { name: 'CODEX_HOME' },
  evidence: {
    detect: {
      level: 'unverified',
      source: '现有代码（视图目录的上级存在）；可执行文件 codex 见 ' + R,
      note: '以可执行文件为准，目录为弱信号（调研）',
    },
    skills: {
      level: 'source',
      source: 'https://github.com/openai/codex/blob/main/codex-rs/ext/skills/src/host_roots.rs',
      note: '~/.codex/skills 已弃用但仍被扫描；现行为 ~/.agents/skills（alternatives，不启用，见 design D7）',
    },
    link: {
      level: 'unverified',
      source: R,
      note: '现状 contents 保持；目录 symlink 官方支持（#8369），junction 未确认，文件级 symlink 可能被省略',
    },
    mcp: { level: 'source', source: 'https://developers.openai.com/codex/mcp；' + R, note: 'TOML 表名 mcp_servers；本变更不写入（writer 为 none）' },
    model: { level: 'source', source: R, note: '顶层 model；profile 形态未验证，不使用；本变更不写入' },
    instructions: {
      level: 'secondary',
      source: 'https://doc.jarvisuni.com/openai/codex/mcp（镜像）；' + R,
      note: '上限 32 KiB 等细节来自镜像，待复核',
    },
    env: {
      level: 'absent',
      source: R,
      note: 'config.toml 没有给 Codex 进程自身设环境变量的键，只有 shell_environment_policy.set 与 MCP env',
    },
    homeEnv: { level: 'source', source: R, note: 'CODEX_HOME 必须是已存在目录' },
  },
};

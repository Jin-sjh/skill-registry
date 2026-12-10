import type { AgentAdapter } from '../schema.js';

const R = '.viberigor/changes/agent-adapter-sdk/source/research-claude-code.md';

// 现有取值（技能目录、linkStyle=contents、.mcp.json、settings.json 的 model）保持不变；
// 新增声明按证据标注。auto 顺序在 link=auto 时才使用，默认行为不引用。
export const claudeCode: AgentAdapter = {
  name: 'claude-code',
  aliases: ['claude'],
  displayName: 'Claude Code',
  paths: { registryDir: '~/.claude-code/skills-registry', configDir: '~/.config/skills-claude-code' },
  detect: { dirs: ['~/.claude'], executables: ['claude'] },
  skills: {
    user: '~/.claude/skills',
    projectViewName: '.claude',
    marker: 'SKILL.md',
    viewFormat: 'native',
    link: { style: 'contents', auto: { win32: ['symlink', 'junction', 'copy'], default: ['symlink', 'copy'] } },
  },
  mcp: { user: '~/.claude.json', project: '.mcp.json', format: 'json', rootKey: 'mcpServers', writer: 'json' },
  model: {
    kind: 'file',
    shape: 'claude-settings',
    project: '.claude/settings.json',
    user: '~/.claude/settings.json',
    field: 'model',
  },
  instructions: {
    user: ['~/.claude/CLAUDE.md', '~/.claude/rules/'],
    project: ['.claude/rules/', 'CLAUDE.local.md'],
  },
  env: { file: ['~/.claude/settings.json', '.claude/settings.json'], key: 'env' },
  homeEnv: { name: 'CLAUDE_CONFIG_DIR' },
  evidence: {
    detect: { level: 'unverified', source: '现有代码（视图目录的上级存在）；可执行文件 claude 见 ' + R },
    skills: { level: 'documented', source: 'https://code.claude.com/docs/en/claude-directory；' + R },
    link: {
      level: 'unverified',
      source: R,
      note: '现状 contents 保持；官方文档称条目可为目录 symlink，junction 与条目内文件 symlink 未说明，issue 证据混杂（#41177、#14836 仍 open）；auto 顺序为推断',
    },
    mcp: {
      level: 'documented',
      source: 'https://code.claude.com/docs/en/settings；' + R,
      note: '项目 .mcp.json 与用户 ~/.claude.json 的路径为官方；用户文件顶层 mcpServers 的精确结构未验证，沿用现有投影行为',
    },
    model: { level: 'documented', source: 'https://code.claude.com/docs/en/settings' },
    instructions: {
      level: 'documented',
      source: 'https://code.claude.com/docs/en/claude-directory',
      note: '候选位置为官方；“哪个最合适”是推断，留给 scene-model',
    },
    env: { level: 'documented', source: 'https://code.claude.com/docs/en/settings', note: 'settings.json 的 env；不展开 ~，只增不删' },
    homeEnv: { level: 'documented', source: R, note: '变量名为官方；其下子路径未验证' },
  },
};

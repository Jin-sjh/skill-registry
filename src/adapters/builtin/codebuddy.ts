import type { AgentAdapter } from '../schema.js';

const R = '.viberigor/changes/agent-adapter-sdk/source/research-codebuddy.md';

// CodeBuddy 的官方文档由摘要工具读取而非逐字抓取，新增声明一律标 secondary（待复核）。
// 现有取值（~/.codebuddy/skills、linkStyle=dir、.mcp.json、models.json）保持不变。
export const codebuddy: AgentAdapter = {
  name: 'codebuddy',
  aliases: [],
  displayName: 'CodeBuddy',
  paths: { registryDir: '~/.codebuddy/skills-registry', configDir: '~/.config/skills-codebuddy' },
  detect: { dirs: ['~/.codebuddy'], executables: ['codebuddy'] },
  skills: {
    user: '~/.codebuddy/skills',
    projectViewName: '.codebuddy',
    marker: 'SKILL.md',
    viewFormat: 'native',
    link: { style: 'dir', auto: { win32: ['symlink', 'junction', 'copy'], default: ['symlink', 'copy'] } },
  },
  mcp: {
    user: '~/.codebuddy/.mcp.json',
    project: '.mcp.json',
    format: 'jsonc',
    rootKey: 'mcpServers',
    userCandidates: ['~/.codebuddy/.mcp.json', '~/.codebuddy/mcp.json', '~/.codebuddy.json'],
    projectCandidates: ['.mcp.json', 'mcp.json'],
    writer: 'json',
  },
  model: {
    kind: 'file',
    shape: 'codebuddy-models',
    project: '.codebuddy/models.json',
    user: '~/.codebuddy/models.json',
  },
  instructions: { user: ['~/.codebuddy/CODEBUDDY.md'], project: ['CODEBUDDY.md', '.codebuddy/rules/'] },
  env: { file: ['~/.codebuddy/settings.json'], key: 'env' },
  homeEnv: { name: 'CODEBUDDY_CONFIG_DIR' },
  evidence: {
    detect: { level: 'unverified', source: '现有代码（视图目录的上级存在）；可执行文件 codebuddy 见 ' + R },
    skills: { level: 'secondary', source: 'https://www.codebuddy.ai/docs/cli/skills；' + R, note: '摘要工具读取，待复核' },
    link: { level: 'unverified', source: R, note: '现状 dir 保持；技能 symlink/junction 官方无说法' },
    mcp: {
      level: 'secondary',
      source: 'https://www.codebuddy.ai/docs/cli/mcp；' + R,
      note: '多候选“取第一个存在”，摘要工具读取；本变更不扩展现有投影行为',
    },
    model: {
      level: 'secondary',
      source: 'https://www.codebuddy.ai/docs/cli/models；' + R,
      note: 'models.json 的 models[] 与 availableModels 即现有投影；内置模型清单未确认，不填默认值',
    },
    instructions: {
      level: 'secondary',
      source: 'https://www.codebuddy.ai/docs/cli/memory；' + R,
      note: 'AGENTS.md 仅无 CODEBUDDY.md 时作回退；CLAUDE.md 未确认，不假定',
    },
    env: { level: 'secondary', source: 'https://www.codebuddy.ai/docs/cli/settings；' + R },
    homeEnv: { level: 'secondary', source: 'https://www.codebuddy.ai/docs/cli/env-vars；' + R },
  },
};

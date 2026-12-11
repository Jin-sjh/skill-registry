import type { AgentAdapter, Evidence } from '../schema.js';

// workbuddy / gemini / copilot / trae：保留现有条目，一律标“未验证”，不新增任何声明。
// 现有取值来自 profiles.ts 改造前的内置表。

const UNVERIFIED: Evidence = { level: 'unverified', source: '现有代码（profiles.ts 改造前的内置表）' };

export const workbuddy: AgentAdapter = {
  name: 'workbuddy',
  aliases: [],
  displayName: 'WorkBuddy',
  paths: { registryDir: '~/.workbuddy/skills-registry', configDir: '~/.config/skills' },
  detect: { dirs: ['~/.workbuddy'], executables: [] },
  skills: {
    user: '~/.workbuddy/skills',
    projectViewName: '.workbuddy',
    marker: 'SKILL.md',
    viewFormat: 'native',
    link: { style: 'dir', auto: {} },
  },
  mcp: { user: '~/.workbuddy/.mcp.json', project: '.mcp.json', format: 'json', rootKey: 'mcpServers', writer: 'json' },
  model: { kind: 'file', shape: 'codebuddy-models', project: '.workbuddy/models.json', user: '~/.workbuddy/models.json' },
  evidence: { detect: UNVERIFIED, skills: UNVERIFIED, link: UNVERIFIED, mcp: UNVERIFIED, model: UNVERIFIED },
};

export const gemini: AgentAdapter = {
  name: 'gemini',
  aliases: [],
  displayName: 'Gemini CLI',
  paths: { registryDir: '~/.gemini/skills-registry', configDir: '~/.config/skills-gemini' },
  detect: { dirs: ['~/.gemini'], executables: [] },
  skills: {
    user: '~/.gemini/skills',
    projectViewName: '.gemini',
    marker: 'SKILL.md',
    viewFormat: 'native',
    link: { style: 'contents', auto: {} },
  },
  evidence: { detect: UNVERIFIED, skills: UNVERIFIED, link: UNVERIFIED },
};

export const copilot: AgentAdapter = {
  name: 'copilot',
  aliases: [],
  displayName: 'GitHub Copilot',
  paths: { registryDir: '~/.copilot/skills-registry', configDir: '~/.config/skills-copilot' },
  detect: { dirs: ['~/.agents'], executables: [] },
  skills: {
    user: '~/.agents/skills',
    projectViewName: '.agents',
    marker: 'SKILL.md',
    viewFormat: 'native',
    link: { style: 'contents', auto: {} },
  },
  mcp: { user: '~/.agents/mcp.json', project: '.mcp.json', format: 'json', rootKey: 'mcpServers', writer: 'json' },
  model: { kind: 'ui-only' },
  evidence: { detect: UNVERIFIED, skills: UNVERIFIED, link: UNVERIFIED, mcp: UNVERIFIED, model: UNVERIFIED },
};

export const trae: AgentAdapter = {
  name: 'trae',
  aliases: [],
  displayName: 'Trae',
  paths: { registryDir: '~/.trae/skills-registry', configDir: '~/.config/skills-trae' },
  detect: { dirs: ['~/.traecli'], executables: [] },
  skills: {
    user: '~/.traecli/skills',
    projectViewName: '.trae',
    marker: 'SKILL.md',
    viewFormat: 'native',
    link: { style: 'contents', auto: {} },
  },
  evidence: { detect: UNVERIFIED, skills: UNVERIFIED, link: UNVERIFIED },
};

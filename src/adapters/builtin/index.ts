import type { AgentAdapter } from '../schema.js';
import { claudeCode } from './claude-code.js';
import { codebuddy } from './codebuddy.js';
import { codex } from './codex.js';
import { copilot, gemini, trae, workbuddy } from './legacy.js';

// 内置顺序固定：决定“第一个已检测到的 Agent”的先后，不得随意调整。
export const BUILTIN_ADAPTERS: AgentAdapter[] = [workbuddy, codebuddy, claudeCode, codex, gemini, copilot, trae];

export const BUILTIN_ORDER: string[] = BUILTIN_ADAPTERS.map((a) => a.name);

// Codex config.toml 的写入器（scene-model 任务 5.4）：把 MCP 与模型的改动收集起来，渲染时一次交给区段编辑器。
import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'smol-toml';
import { mcpDigestOf, modelDigestOf } from '../harness.js';
import type { MCPDefinition } from '../types.js';
import { codexEntry, codexServerNames, codexTopLevel, editCodexToml } from './codex-toml.js';
import type { CodexEdit } from './codex-toml.js';
import { ProjectionUnsafe } from './errors.js';
import type { TargetWriter } from './target.js';

type TomlState = { file: string; text: string; edit: CodexEdit; rendered?: string };

const docOf = (s: TomlState): Record<string, any> => {
  try {
    return parse((s.rendered ?? s.text).replace(/^﻿/, '')) as Record<string, any>;
  } catch {
    return {};
  }
};

export const tomlWriter: TargetWriter<TomlState> = {
  load(file) {
    const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
    try {
      parse(text.replace(/^﻿/, ''));
    } catch (e) {
      return { ok: false, error: `目标文件无法解析：${file}（${e instanceof Error ? e.message.split('\n')[0] : String(e)}）` };
    }
    return { ok: true, state: { file, text, edit: { remove: [], add: [] } } };
  },
  serverNames: (s) => codexServerNames(s.text),
  applyMcp(s, remove: string[], add: MCPDefinition[]) {
    // 接管（--adopt）的同名手写条目也要先删除它的区段
    const existing = new Set(codexServerNames(s.text));
    s.edit.remove = [...new Set([...remove, ...add.map((d) => d.name).filter((n) => existing.has(n))])];
    s.edit.add = add;
  },
  applyModel(s, _mc, model) {
    s.edit.model = model;
  },
  render(s) {
    const r = editCodexToml(s.text, s.edit);
    if (!r.ok) throw new ProjectionUnsafe(`${s.file}：${r.reason}`);
    s.rendered = r.text;
    return r.text;
  },
  warnings(s) {
    const top = codexTopLevel(s.text);
    return typeof top.profile === 'string'
      ? [`${s.file} 设置了顶层 profile = "${top.profile}"：该 profile 里的 model 可能覆盖顶层 model（推断，未验证）`]
      : [];
  },
  mcpDigest(s, managed) {
    const sv = docOf(s).mcp_servers;
    const servers: Record<string, unknown> = sv && typeof sv === 'object' ? sv : {};
    return mcpDigestOf(servers, managed);
  },
  modelDigest: (s, mc, model) => modelDigestOf(docOf(s), mc, model),
};

export { codexEntry };

// JSON 目标文件的写入器（scene-model 任务 5.1）：MCP 写顶层 mcpServers，模型按 claude-settings / codebuddy-models 形状写。
import { existsSync, readFileSync } from 'node:fs';
import { mcpDigestOf, modelDigestOf, toMcpServerEntry } from '../harness.js';
import type { ModelConfig } from '../adapters/schema.js';
import type { MCPDefinition } from '../types.js';
import type { TargetWriter } from './target.js';

type JsonState = { doc: Record<string, any>; warnings: string[] };

function servers(s: JsonState): Record<string, unknown> {
  const raw = s.doc.mcpServers;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (raw !== undefined) s.warnings.push('目标缺少有效的 mcpServers 字段，按空对象重建');
  s.doc.mcpServers = {};
  return s.doc.mcpServers;
}

export const jsonWriter: TargetWriter<JsonState> = {
  load(file) {
    if (!existsSync(file)) return { ok: true, state: { doc: {}, warnings: [] } };
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, error: `目标文件不是 JSON 对象，无法解析：${file}` };
      return { ok: true, state: { doc: parsed, warnings: [] } };
    } catch (e) {
      return { ok: false, error: `目标文件无法解析：${file}（${e instanceof Error ? e.message : String(e)}）` };
    }
  },
  serverNames: (s) => Object.keys(s.doc.mcpServers && typeof s.doc.mcpServers === 'object' ? s.doc.mcpServers : {}),
  applyMcp(s, remove: string[], add: MCPDefinition[]) {
    const sv = servers(s);
    for (const n of remove) delete sv[n];
    for (const d of add) sv[d.name] = toMcpServerEntry(d);
  },
  applyModel(s, mc: ModelConfig, model: string) {
    if (mc.shape === 'codebuddy-models') {
      const models = Array.isArray(s.doc.models) ? s.doc.models : [];
      if (!models.some((m: any) => m && m.id === model)) models.push({ id: model, name: model });
      s.doc.models = models;
      s.doc.availableModels = [model];
      return;
    }
    s.doc[mc.field ?? 'model'] = model;
  },
  render: (s) => JSON.stringify(s.doc, null, 2) + '\n',
  warnings: (s) => s.warnings,
  mcpDigest: (s, managed) => mcpDigestOf(servers(s), managed),
  modelDigest: (s, mc, model) => modelDigestOf(s.doc, mc, model),
};

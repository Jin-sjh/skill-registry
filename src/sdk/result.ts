// SDK 结果里的动作条目（design D2）：{ code, message, path?, label? }。
//
// - message 是与改造前输出逐字相同的中文句子，渲染器原样输出；对外契约以 code 为准。
// - 带 label 的条目对应 console.log(label, path) 的两参数形式（防止路径里的 % 被当作格式符）。
// - 低层模块（materialize / harness / registry）仍返回句子；code 由本文件按句式归类。
//   每个句式都有测试覆盖（test/sdk-result-shape.test.ts），新增句式时归类表必须同步，否则得到 'other'。

export type ActionCode =
  // 视图物化（materialize）
  | 'prune.dry-run'
  | 'prune.removed'
  | 'prune.kept'
  | 'link.dry-run'
  | 'link.copy'
  | 'link.copy-fallback'
  | 'link.contents'
  | 'link.contents-copy-fallback'
  | 'link.symlink'
  | 'link.junction'
  | 'link.copy.failed'
  | 'link.failed'
  | 'link.restored'
  | 'link.restore-copied'
  | 'link.dangling'
  | 'view.residue-cleaned'
  | 'backup.created'
  | 'backup.missing'
  | 'view.restored'
  // harness 投影
  | 'mcp.remove.dry-run'
  | 'mcp.write.dry-run'
  | 'mcp.written'
  | 'mcp.removed'
  | 'mcp.write.skipped'
  | 'model.ui-hint'
  | 'model.write.dry-run'
  | 'model.written'
  | 'model.field.dry-run'
  | 'model.field.set'
  | 'file.backed-up'
  | 'file.restored'
  // 注册表吸入
  | 'migrate.skip'
  | 'migrate.dry-run'
  | 'migrate.copied'
  | 'migrate.legacy-dry-run'
  | 'migrate.legacy'
  | 'other';

export interface Action {
  code: ActionCode;
  message: string;
  path?: string;
  label?: string;
}

// 句式归类表：按顺序匹配，第一个命中的生效（更具体的句式在前）。
const RULES: Array<[RegExp, ActionCode]> = [
  [/^\[dry-run\] 将移除 harness 管理的 server /, 'mcp.remove.dry-run'],
  // scene-model 按目标文件投影（projection/target.ts）
  [/^\[dry-run\] 将移除受管的 server /, 'mcp.remove.dry-run'],
  [/^已移除受管的 server /, 'mcp.removed'],
  [/^已写入 server /, 'mcp.written'],
  [/^\[dry-run\] 将设置模型 /, 'model.write.dry-run'],
  [/^已设置模型 /, 'model.written'],
  [/^\[dry-run\] 将写入 server /, 'mcp.write.dry-run'],
  [/^\[dry-run\] 将写入模型 /, 'model.write.dry-run'],
  [/^\[dry-run\] 将设置 /, 'model.field.dry-run'],
  [/^\[dry-run\] 将移除 /, 'prune.dry-run'],
  [/^\[dry-run\] 将 (symlink|copy|auto) /, 'link.dry-run'],
  [/^\[dry-run\] would copy /, 'migrate.dry-run'],
  [/^已移除 /, 'prune.removed'],
  [/^\(未 prune，保留\) /, 'prune.kept'],
  [/^copy\(contents，symlink 不可用，已复制\) /, 'link.contents-copy-fallback'],
  [/^copy\((symlink|symlink、junction|junction) 不可用，已复制\) /, 'link.copy-fallback'],
  [/^copy /, 'link.copy'],
  [/^symlink\(contents\) /, 'link.contents'],
  [/^symlink /, 'link.symlink'],
  [/^junction /, 'link.junction'],
  [/^复制失败 /, 'link.copy.failed'],
  [/^链接失败 /, 'link.failed'],
  [/^已恢复链接\((symlink|junction)\) /, 'link.restored'],
  [/^链接无法重建，已复制 /, 'link.restore-copied'],
  [/^已按复制策略恢复 /, 'link.restore-copied'],
  [/^链接无法重建 /, 'link.failed'],
  [/^悬空链接未恢复 /, 'link.dangling'],
  [/^已清理残留 /, 'view.residue-cleaned'],
  [/^已备份.*视图 ->$/, 'backup.created'],
  [/^已备份 /, 'file.backed-up'],
  [/^备份不存在: /, 'backup.missing'],
  [/^已恢复视图 <- /, 'view.restored'],
  [/^已恢复 /, 'file.restored'],
  [/^已写入 \d+ 个 MCP server -> /, 'mcp.written'],
  [/^启用的 MCP 列表为空且目标不存在，跳过写入$/, 'mcp.write.skipped'],
  [/^提示：请在 .+ 的 UI 中选择模型 /, 'model.ui-hint'],
  [/^已写入模型 /, 'model.written'],
  [/^已设置 /, 'model.field.set'],
  [/^skip \(exists\) /, 'migrate.skip'],
  [/^copied /, 'migrate.copied'],
  [/^\[dry-run\] 并入 /, 'migrate.legacy-dry-run'],
  [/^并入 /, 'migrate.legacy'],
];

export function actionCode(message: string): ActionCode {
  for (const [re, code] of RULES) if (re.test(message)) return code;
  return 'other';
}

export function toAction(message: string): Action {
  return { code: actionCode(message), message };
}

export function toActions(messages: readonly string[]): Action[] {
  return messages.map(toAction);
}

// 两参数形式的日志条目（如 ['已备份全局视图 ->', 路径]）
export function labeledAction(label: string, path: string): Action {
  return { code: actionCode(label), message: `${label} ${path}`, label, path };
}

// restore 的文字输出：列表、预览、结果。预览里总是显示 ID（序号会随新备份变化）。
import type { Client } from '../../sdk/index.js';
import { err, log } from './io.js';

type BackupList = ReturnType<Client['backups']['list']>;
type RestoreResult = ReturnType<Client['backups']['restore']>;

const KIND: Record<BackupList[number]['kind'], string> = {
  view: '视图',
  mcp: 'MCP 投影',
  model: '模型投影',
  uninstall: '卸载',
  update: '更新',
};

export function renderBackupList(list: BackupList): void {
  if (!list.length) {
    log('没有找到备份（视图、MCP 与模型投影、技能卸载与更新的备份）。');
    return;
  }
  log(`备份 (${list.length})，从新到旧：`);
  for (const b of list) log(`  ${b.index}. ${b.id}  ${KIND[b.kind]} -> ${b.restoreTo}`);
  log('预览: skills restore <序号或 ID>；序号会随新备份变化，ID 不变');
}

export function renderRestore(result: RestoreResult): void {
  switch (result.status) {
    case 'not-found':
      err(`备份不存在: ${result.ref}（skills restore 查看列表）`);
      return;
    case 'conflict':
      err(`无法恢复 ${result.backup.id}: ${result.message}`);
      return;
    case 'failed':
      err(`恢复失败 ${result.backup.id}，已回到恢复前的状态: ${result.message}`);
      return;
    case 'preview': {
      const b = result.backup;
      log(`备份: ${b.id}（${KIND[b.kind]}）`);
      log(`  路径: ${b.path}`);
      if (b.kind === 'uninstall') {
        log(result.targetExists ? `  ${result.target} 已存在，无法恢复` : `  将移回 ${result.target}，并恢复来源记录`);
      } else if (b.kind === 'update') {
        log(`  将覆盖 ${result.target}（当前版本先移入一份新的更新备份）`);
      } else {
        log(result.targetExists ? `  将覆盖 ${result.target}（当前内容先备份）` : `  将写入 ${result.target}（当前不存在）`);
      }
      if (result.current) log(`  当前视图的条目: ${result.current.join(', ') || '(无)'}`);
      if (result.incoming) log(`  备份里的条目: ${result.incoming.join(', ') || '(无)'}`);
      log(`执行: skills restore ${b.id} --apply`);
      return;
    }
    case 'ok':
      result.lines.forEach((line) => log(line));
      if (result.saved) log(`恢复前的内容已备份到 ${result.saved}`);
  }
}

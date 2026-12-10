// 视图同步、场景切换与订阅增删的文字输出（与改造前 index.ts 逐字相同）。
import type { SubscriptionResult, SyncRunResult } from '../../sdk/index.js';
import { err, log } from './io.js';

export function renderSync(result: SyncRunResult): void {
  if (result.restore) {
    // I-001：这里保留 forEach(log) 的原始形态（会多输出下标与数组），见 .viberigor/issues.md
    result.actions.map((a) => a.message).forEach(log);
    return;
  }
  if (result.missingProjectConfig) {
    err('当前目录未找到 .skills.toml，无法同步项目视图。');
    return;
  }
  result.warnings.forEach((warning) => log('⚠️', warning));
  if (result.blocked) {
    result.errors.forEach((error) => err('❌', error));
    err('存在错误，未物化任何视图。');
    return;
  }
  for (const action of result.actions) {
    if (action.label !== undefined) log(action.label, action.path);
    else log(action.message);
  }
  if (result.summary && !result.summary.dryRun) {
    const s = result.summary;
    log(
      `✓ 已同步场景 ${s.scene}` +
        (s.globalCount !== undefined ? `：全局 ${s.globalCount} 个` : '') +
        (s.projectCount !== undefined ? `，项目 ${s.projectCount} 个` : ''),
    );
  }
}

export function renderUse(scene: string, result: SyncRunResult): void {
  log('已切换到统一场景', scene);
  renderSync(result);
}

export function renderSubscription(action: 'add' | 'remove', name: string, result: SubscriptionResult): void {
  if (result.status === 'no-project-root') {
    err('当前目录未识别到项目根目录。');
    return;
  }
  const where = result.scope === 'project' ? '项目' : '全局';
  if (action === 'add') log('已添加 ' + name + ' 到' + where + '场景 ' + result.scene);
  else log('已从' + where + '场景 ' + result.scene + ' 移除 ' + name);
  renderSync(result.sync);
}

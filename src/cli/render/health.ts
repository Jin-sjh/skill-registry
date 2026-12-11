// 健康检查的文字输出：逐项 ✓ / ⚠️ / ❌，末行合计。
import type { Client } from '../../sdk/index.js';
import { log } from './io.js';

type HealthReport = ReturnType<Client['doctor']['check']>;

const MARK = { ok: '✓', warn: '⚠️', error: '❌' } as const;

export function renderHealth(report: HealthReport): void {
  for (const item of report.items) log(`${MARK[item.level]} ${item.message}`);
  if (report.findings.length) log('（依赖扫描是 best-effort 静态扫描，动态调用可能漏检，请人工 review）');
  if (report.items.some((i) => i.fix)) {
    log('可自动修复的项（悬空链接重建、过期副本重新复制，修改前先备份视图）: skills doctor --fix');
  }
  const { ok, warn, error } = report.summary;
  log(`合计: ${ok} 项通过，${warn} 项警告，${error} 项错误`);
}

type HealthFixResult = ReturnType<Client['doctor']['fix']>;

export function renderHealthFix(result: HealthFixResult): void {
  if (!result.fixed.length) {
    log('没有可自动修复的项（只处理订阅解析结果里、注册表版本存在的悬空链接与过期副本）。');
  } else {
    log('修复:');
    for (const b of result.backups) log(`  已备份${b.scope === 'project' ? '项目' : '全局'}视图 -> ${b.backup}`);
    for (const f of result.fixed) {
      const id = `${f.name}@${f.version}`;
      if (!f.ok) log(`  ❌ ${id}：未修复（${f.action}）`);
      else if (f.overwritten) log(`  ✓ ${id}：过期副本已被注册表内容覆盖，原内容在 ${f.backupEntry}`);
      else log(`  ✓ ${id}：悬空链接已重建（${f.action}）`);
    }
    log('  撤销: skills sync --restore <备份路径>');
  }
  log('复查:');
  renderHealth(result.after);
}

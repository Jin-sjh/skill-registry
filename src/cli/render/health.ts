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

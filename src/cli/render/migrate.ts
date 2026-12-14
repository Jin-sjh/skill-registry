// migrate 命令的文字输出（scene-model 任务 3.5）。
import type { MigrateResult, RollbackResult } from '../../sdk/index.js';
import { err, log } from './io.js';

export function renderMigrate(r: MigrateResult): void {
  if (r.status === 'nothing') {
    log('没有需要迁移的配置。');
    return;
  }
  if (r.status === 'blocked') {
    err('迁移无法进行，未写任何文件：');
    for (const x of r.reasons) err(`  ${x.file}：${x.reason}`);
    err('可用 skills migrate --skip-agent <名> 跳过某个 Agent，或 --rename <旧名>=<新名> 修正场景名。');
    return;
  }
  log(r.status === 'preview' ? '迁移预览（未写入）：' : '已迁移到场景模型：');
  for (const a of r.agents) log(`  ${a.agent}：${a.path}${a.created ? '（新建）' : ''}`);
  if (r.skipped.length) log(`  跳过的 Agent：${r.skipped.join(', ')}`);
  log(`共享场景：${r.scenes.join(', ')}`);
  const rep = r.report;
  for (const e of rep.expanded) log(`  ${e.agent} 的场景 ${e.scene}：空订阅展开为 ${e.count} 个技能`);
  for (const c of rep.createdScenes) log(`  ${c.agent}：当前场景 ${c.scene} 不存在，已新建`);
  for (const h of rep.harnessRenames) log(`  harness 改名：${h.from} → ${h.to}`);
  for (const m of rep.mcpRenames) log(`  ${m.agent} 的 MCP 定义在定义库中改名：${m.from} → ${m.to}（投影键不变）`);
  for (const s of rep.sceneRenames) log(`  场景改名：${s.from} → ${s.to}`);
  for (const [agent, h] of Object.entries(rep.activeHarness)) log(`  ${agent} 的 active_harness=${h} 不再使用（当前场景保持不变）`);
  for (const l of r.lockRewrites) log(`  ${l.agent} 的投影记录：${l.from} → ${l.to}`);
  if (r.status === 'preview') log('执行：skills migrate --apply');
  else log('回退：skills migrate --rollback');
}

export function renderRollback(r: RollbackResult): void {
  if (r.status === 'nothing') {
    log('没有可回退的迁移。');
    return;
  }
  log(r.status === 'preview' ? `回退预览（未写入）：迁移 ${r.stamp}` : `已回退迁移 ${r.stamp}：`);
  for (const x of r.restore) log(`  复原 ${x.path} ← ${x.backup}`);
  for (const p of r.remove) log(`  删除迁移时新建的 ${p}`);
  log(`  共享场景文件改名为 ${r.workbench.to}`);
  if (r.workbench.restoredFrom) log(`  放回迁移前的共享场景文件 ← ${r.workbench.restoredFrom}`);
  log('迁移之后在新模型下的修改不会带回；视图与投影文件不受影响（需要时用 skills restore）。');
  if (r.status === 'preview') log('执行：skills migrate --rollback --apply');
}

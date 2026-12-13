// 视图同步、场景切换与订阅增删的文字输出（与改造前 index.ts 逐字相同）。
import type { ProjectionResult, SceneUseAgent, SubscriptionResult, SyncRunResult, WorkbenchEditResult, WorkbenchSyncResult, WorkbenchUseResult } from '../../sdk/index.js';
import { err, log } from './io.js';

export function renderSync(result: SyncRunResult): void {
  if (result.restore) {
    result.actions.forEach((a) => log(a.message));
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

// ---- scene-model：多 Agent 的 use 与 sync（任务 4.4）----
type AnyGroup = { agent: string; status: string; [k: string]: unknown };

function outputProjection(r: ProjectionResult): void {
  r.actions.forEach((a) => log(a.message));
  r.warnings.forEach((w) => log('⚠️', w));
  r.errors.forEach((e) => err('❌', e));
}

// 单个显式 Agent 时不打印分组标题
function eachGroup(groups: AnyGroup[], explicit: boolean, body: (g: AnyGroup) => void): void {
  for (const g of groups) {
    if (!explicit || groups.length > 1) log(`== ${g.agent} ==`);
    if (g.status === 'error') {
      const e = g.error as { code: string; message: string };
      err(`❌ ${e.message}（${e.code}）`);
    } else if (g.status === 'agent-not-migrated') {
      err(`${g.agent} 尚未纳入场景模型，跳过。运行 skills migrate --apply 纳入`);
    } else body(g);
  }
}

function skippedLine(skipped: string[]): void {
  if (skipped.length) log(`已跳过（迁移时被排除）：${skipped.join(', ')}`);
}

export function renderMigrationRequired(): void {
  err('配置尚未迁移到场景模型：先运行 skills migrate 预览，skills migrate --apply 执行。');
}

export function renderSceneUse(scene: string | undefined, r: WorkbenchUseResult, explicit: boolean): void {
  if (r.status === 'migration-required') return renderMigrationRequired();
  if (r.status === 'scene-missing') {
    err(`场景 ${r.scene} 不存在。创建：skills scene add ${r.scene}`);
    return;
  }
  if (r.status === 'no-project-root') {
    err('当前目录未识别到项目根目录。');
    return;
  }
  if (r.status === 'not-pinned') {
    err(`项目 ${r.project} 没有固定场景，无需取消。`);
    return;
  }
  const pre = r.dryRun ? '[dry-run] 将' : '已';
  if (r.scope === 'project') log(r.unpin ? `${pre}取消项目的场景固定：${r.project}` : `${pre}把项目固定到场景 ${scene}：${r.project}`);
  eachGroup(r.agents as AnyGroup[], explicit, (g) => {
    const u = g as unknown as Omit<SceneUseAgent, 'sync' | 'mcp' | 'model'> & { sync: SyncRunResult; mcp?: ProjectionResult; model?: ProjectionResult };
    if (r.scope === 'global') log(r.dryRun ? `[dry-run] 将切换到场景 ${scene}` : `已切换到场景 ${scene}`);
    renderSync(u.sync);
    if (u.mcp) outputProjection(u.mcp);
    if (u.model) outputProjection(u.model);
    u.warnings.forEach((w) => log('⚠️', w));
  });
  skippedLine(r.skipped);
  if (r.followers.length) {
    log(`${r.followers.length} 个已登记项目未固定场景，跟随全局；进入项目后运行 skills sync 更新项目视图：`);
    r.followers.forEach((p) => log(`  ${p}`));
  }
}

export function renderSceneSync(r: WorkbenchSyncResult, explicit: boolean): void {
  if (r.status === 'migration-required') return renderMigrationRequired();
  eachGroup(r.agents as AnyGroup[], explicit, (g) => renderSync((g as unknown as { sync: SyncRunResult }).sync));
  skippedLine(r.skipped);
}

export function renderSceneEdit(r: WorkbenchEditResult, explicit: boolean): void {
  switch (r.status) {
    case 'migration-required':
      return renderMigrationRequired();
    case 'skill-missing':
      err(`注册表中没有 ${r.skill}。先安装：skills install <来源>`);
      return;
    case 'range-unsatisfied':
      err(`${r.skill} 没有满足 ${r.range} 的版本（已有：${r.versions.join(', ')}）`);
      return;
    case 'scene-missing':
      err(`场景 ${r.scene} 不存在。创建：skills scene add ${r.scene}`);
      return;
    case 'scene-ambiguous':
      err('各 Agent 的当前场景不同，请用 --scene 指定：');
      Object.entries(r.scenes).forEach(([a, sc]) => err(`  ${a}: ${sc}`));
      return;
    case 'override-needs-agent':
      err('--override 改单个 Agent 的覆盖，需要用 --agent 指定 Agent');
      return;
    case 'no-project-root':
      err('当前目录未识别到项目根目录。');
      return;
    case 'not-subscribed':
      err(`${r.skill} 不在场景 ${r.scene} 的订阅里`);
      return;
  }
  const where = r.scope === 'project' ? '项目追加' : r.override ? `覆盖` : '场景';
  if (r.action === 'add') log(r.changed ? `已添加 ${r.skill} 到${where === '场景' ? '' : where + '：'}场景 ${r.scene}` : `${r.skill} 已在场景 ${r.scene} 的订阅里`);
  else log(`已从${where === '场景' ? '' : where + '：'}场景 ${r.scene} 移除 ${r.skill}`);
  if (r.overridden.length) log(`⚠️ ${r.overridden.join('、')} 对场景 ${r.scene} 有技能覆盖，此次修改对它们不生效`);
  eachGroup(r.agents as AnyGroup[], explicit, (g) => renderSync((g as unknown as { sync: SyncRunResult }).sync));
  skippedLine(r.skipped);
}

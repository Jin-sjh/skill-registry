// init、import、list、why、doctor、store prune 的文字输出。import 的输出与改造前的 init 逐字相同。
import type { Client } from '../../sdk/index.js';
import { err, log } from './io.js';

type ImportResult = ReturnType<Client['registry']['import']>;
type BootstrapResult = ReturnType<Client['registry']['init']>;
type EffectiveResult = ReturnType<Client['scene']['effective']>;
type DoctorFinding = ReturnType<Client['doctor']['run']>[number];
type Orphan = ReturnType<Client['registry']['orphans']>[number];

export function renderBootstrap(result: BootstrapResult): void {
  log(result.created ? `已创建配置 ${result.configFile}（含 general 场景）` : `配置已存在，跳过: ${result.configFile}`);
  log(`检测到的 Agent: ${result.agents.join(', ') || '(无)'}`);
  log('导入已有技能: skills import（预览），确认后加 --apply；项目视图用 skills import --project');
}

// init --apply / init --project：不再吸入，只提示改用 import。
export function renderInitMoved(use: string): void {
  log(`init 不再导入技能，未执行任何改动。请改用: skills ${use}`);
}

export function renderImport(result: ImportResult, apply: boolean): void {
  if (result.status === 'no-project-root') {
    err('当前目录未识别到项目根目录。');
    return;
  }
  const { source, plans, registry: reg, projectOnly } = result;
  log(`扫描来源: ${source}`);
  log(`注册表目标: ${reg}`);
  log(`发现 ${plans.length} 个${projectOnly ? '项目' : '全局'}技能可迁入注册表：`);
  if (plans.length === 0) {
    log('未发现包含 SKILL.md 的技能目录。请确认扫描来源路径，或使用 --project 扫描当前项目视图。');
  }
  if (!apply) {
    plans.forEach((plan) => log(`  ${plan.exists ? '(已存在)' : '(待复制)'} ${plan.name}@${plan.version}`));
    log('预览模式（未改动）。确认无误后执行 --apply。');
    return;
  }
  const applied = result.applied!;
  if (applied.createdConfig) log('已创建配置', applied.createdConfig);
  // I-001：这里保留 forEach(log) 的原始形态（会多输出下标与数组），见 .viberigor/issues.md
  applied.migrated.forEach(log);
  applied.legacy.forEach(log);
  if (applied.createdProjectConfig) log('已创建项目 .skills.toml');
  log(`✓ 已吸入注册表 ${reg}`);
}

// agentName：命令行里请求的名字（可能是别名或大小写不同的写法），与改造前一样原样显示。
export function renderList(agentName: string, result: EffectiveResult): void {
  const { activeScene, mode, context } = result;
  log(`agent: ${agentName}  场景: ${activeScene}  模式: ${mode}`);
  log(`全局技能 (${context.globalSkills.length})：`);
  context.globalSkills.forEach((skill) => log(`  ${skill.name}@${skill.version}`));
  log(`项目技能 (${context.projectSkills.length})：`);
  context.projectSkills.forEach((skill) => log(`  ${skill.name}@${skill.version}`));
  log(`最终有效技能 (${context.effectiveSkills.length})：`);
  context.effectiveSkills.forEach((skill) => log(`  ${skill.name}@${skill.version} [${skill.scope}]`));
  context.warnings.forEach((warning) => log('⚠️', warning));
}

export function renderWhy(result: WhyResult): void {
  if (result.status === 'not-in-registry') {
    err(`注册表没有 ${result.name}（${result.registry}）。安装: skills install <来源>`);
    return;
  }
  log(`${result.name}  注册表: ${result.registry}`);
  log('版本:');
  for (const v of result.versions) {
    log(`  ${result.name}@${v.version}  来源: ${sourceText(v.source)}`);
    log(`      路径: ${v.dir}`);
    log(`      depends_on: ${v.dependsOn.join(', ') || '(无)'}`);
  }
  log(`依赖它的技能: ${result.dependents.map((d) => `${d.name}@${d.version}`).join(', ') || '(无)'}`);
  log('订阅它的场景:');
  if (!result.subscriptions.length) log('  (无)');
  for (const s of result.subscriptions) {
    const who = s.kind === 'project' ? '当前项目的场景' : `${s.owner} 的全局场景`;
    log(`  ${who} ${s.scene} → ${result.name}@${s.version}${s.implicit ? '（宽松模式下订阅列表为空，选中全部技能）' : ''}`);
    log(`      来源配置: ${s.configFile}`);
  }
  log('Agent 视图:');
  if (!result.agents.length) log('  (无)');
  for (const a of result.agents) log(`  ${agentStateText(a)}  ${result.name}@${a.version}  ${a.path}`);
  result.errors.forEach((e) => log('⚠️', e));
  if (result.effective) {
    const live = result.agents.filter((a) => a.agent === result.agent && (a.state === 'link' || a.state === 'copy'));
    log(`在当前 Agent（${result.agent}）生效: ${live.map((a) => `${result.name}@${a.version} [${a.scope}]`).join(', ')}`);
    return;
  }
  const why = {
    'not-subscribed': '注册表有，但没有任何场景订阅',
    'not-active': '已有场景订阅，但不在当前 Agent 的激活场景里',
    'not-linked': `已订阅，视图中为 ${result.viewState}`,
  }[result.reason!];
  log(`在当前 Agent（${result.agent}）未生效: ${why}`);
}

export function renderDoctor(findings: DoctorFinding[]): void {
  if (!findings.length) {
    log('✓ 未检测到未声明的跨技能引用。');
    return;
  }
  log(`发现 ${findings.length} 个技能可能缺少 depends_on 声明：`);
  for (const finding of findings) {
    log(`  ${finding.skill}@${finding.version} 建议声明: ${finding.suggested.join(', ')}`);
  }
  log('（best-effort 静态扫描，动态调用可能漏检，请人工 review）');
}

function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// renamed：经旧名 store prune 调用时多一行改名提示。
export function renderOrphans(orphans: Orphan[], renamed: boolean): void {
  if (!orphans.length) {
    log('✓ 没有孤立版本（已检查共用注册表的全部 Agent 与当前项目）。');
  } else {
    log(`发现 ${orphans.length} 个不被任何场景选中的版本（只列出，不删除）：`);
    for (const o of orphans) log(`  ${o.name}@${o.version}  ${sizeText(o.bytes)}  ${o.path}`);
    log('已检查共用注册表的全部 Agent 与当前项目；其他项目的 .skills.toml 无法检查。');
    log('如需移除某个版本: skills uninstall <名>@<版本>');
  }
  if (renamed) log('`store prune` 已改名为 `store orphans`，从不删除。');
}

type InventoryResult = ReturnType<Client['registry']['list']>;
type WhyResult = ReturnType<Client['registry']['why']>;
type InventoryRow = Extract<InventoryResult, { status: 'ok' }>['rows'][number];

export function sourceText(source: InventoryRow['source']): string {
  if (!source) return '未知';
  const sub = source.subpath ? `/${source.subpath}` : '';
  switch (source.kind) {
    case 'github':
      return `GitHub ${source.location}${sub}${source.ref ? `@${source.ref}` : ''}`;
    case 'zip':
      return `ZIP ${source.location}`;
    case 'local':
      return `本地 ${source.location}`;
    case 'import':
      return `导入 ${source.location}`;
  }
}

export const agentStateText = (a: Pick<InventoryRow['agents'][number], 'agent' | 'scope' | 'state'>): string =>
  `${a.agent}(${a.scope === 'project' ? '项目:' : ''}${a.state})`;

export function renderInventory(result: InventoryResult): void {
  if (result.status === 'unknown-agent') {
    err(`未知的 Agent: ${result.agent}（可用: ${result.known.join(', ')}）`);
    return;
  }
  if (result.status === 'unknown-scene') {
    err(`场景不存在: ${result.scene}（现有场景: ${result.scenes.join(', ') || '无'}）`);
    return;
  }
  log(`注册表: ${result.registry}`);
  log(`当前 Agent: ${result.agent}  激活场景: ${result.activeScene}  查看的 Agent: ${result.agents.join(', ') || '(未检测到)'}`);
  if (result.scene !== undefined) log(`只列场景 ${result.scene} 选中的版本`);
  if (!result.rows.length) log('  (没有技能)');
  for (const r of result.rows) {
    log(
      `  ${r.name}@${r.version}  来源: ${sourceText(r.source)}  场景: ${r.scenes.join(', ') || '-'}  当前场景: ${r.inActiveScene ? '是' : '否'}  Agent: ${r.agents.map(agentStateText).join(', ') || '-'}`,
    );
  }
  result.errors.forEach((e) => log('⚠️', e));
  log('当前 Agent 的解析结果（全局、项目、有效）: skills list --effective');
}

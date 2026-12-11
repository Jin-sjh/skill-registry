// init、import、list、why、doctor、store prune 的文字输出。import 的输出与改造前的 init 逐字相同。
import type { Client } from '../../sdk/index.js';
import { err, log } from './io.js';

type ImportResult = ReturnType<Client['registry']['import']>;
type BootstrapResult = ReturnType<Client['registry']['init']>;
type EffectiveResult = ReturnType<Client['scene']['effective']>;
type WhyHit = ReturnType<Client['scene']['why']>[number];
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

export function renderWhy(name: string, hits: WhyHit[]): void {
  if (!hits.length) {
    err(`当前场景未解析出 ${name}`);
    return;
  }
  hits.forEach((hit) => {
    log(`${hit.name}@${hit.version} [${hit.scope}]`);
    // I-008：命令行一直显示 (未知)（改造前没有传来源配置）。保持输出不变；SDK 结果与 --json 里有真实来源。
    log(`  来源配置: (未知)`);
    log(`  路径: ${hit.dir}`);
    log(`  depends_on: ${hit.dependsOn.join(', ') || '(无)'}`);
  });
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

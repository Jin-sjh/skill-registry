// scene 命令族的文字输出（scene-model 任务 4.1）。
import type { CaptureResult, SceneExportResult, SceneImportResult, SceneListResult, SceneShowResult } from '../../sdk/index.js';
import { err, log } from './io.js';

type Status = { status: string; [k: string]: unknown };

const fmtModel = (m?: { tier?: string; name?: string }): string => (m ? (m.name ? `模型 ${m.name}` : `档位 ${m.tier}`) : '无模型');

export function renderSceneList(r: SceneListResult): void {
  if (r.notice) err(r.notice);
  log(`场景（${r.scenes.length}）：`);
  for (const s of r.scenes) {
    const mark = s.name === r.active ? '* ' : '  ';
    const extra = [
      s.activeFor.length ? `当前：${s.activeFor.join(', ')}` : '',
      s.overriddenBy.length ? `有覆盖：${s.overriddenBy.join(', ')}` : '',
    ].filter(Boolean);
    log(`${mark}${s.name}  技能 ${s.skills.length} · MCP ${s.mcp.length} · ${fmtModel(s.model)}${extra.length ? `  （${extra.join('；')}）` : ''}`);
  }
}

export function renderSceneShow(r: SceneShowResult): void {
  if (r.status === 'scene-missing') {
    err(`场景 ${r.scene} 不存在。创建：skills scene add ${r.scene}`);
    return;
  }
  if (r.notice) err(r.notice);
  log(`场景 ${r.name}`);
  log(`  技能：${r.shared.skills.join(', ') || '（无）'}`);
  log(`  MCP：${r.shared.mcp.join(', ') || '（无）'}`);
  log(`  ${fmtModel(r.shared.model)}`);
  for (const [agent, o] of Object.entries(r.overrides)) {
    const parts = [o.skills ? `技能 ${o.skills.join(', ') || '（无）'}` : '', o.mcp ? `MCP ${o.mcp.join(', ') || '（无）'}` : '', o.model ? fmtModel(o.model) : ''].filter(Boolean);
    log(`  ${agent} 的覆盖：${parts.join('；')}`);
  }
  if (r.effective) log(`  本 Agent 生效：技能 ${r.effective.skills.join(', ') || '（无）'}；MCP ${r.effective.mcp.join(', ') || '（无）'}；${fmtModel(r.effective.model)}`);
  for (const f of r.reserved) log(`  ${f.facet}：未实现${f.present ? '（已有内容，原样保留）' : ''}`);
}

// 写入命令的通用失败输出；成功时打印 ok 行。返回是否成功。
const IMPORT = '\u0000import';

export function renderSceneWrite(r: Status, ok: string): void {
  switch (r.status) {
    case 'ok':
      log(ok);
      return;
    case 'migration-required':
      err('配置尚未迁移到场景模型：先运行 skills migrate 预览，skills migrate --apply 执行。');
      return;
    case 'invalid-name':
      err(`场景名不合法：${JSON.stringify(r.name)}（不能为空，不能含控制字符、/ 或 \\，不超过 64 个字符）`);
      return;
    case 'scene-missing':
      err(`场景 ${r.scene} 不存在。创建：skills scene add ${r.scene}`);
      return;
    case 'scene-exists':
      err(`场景 ${r.scene} 已存在${ok === IMPORT ? '。导入为新名字：加 --as <名>' : ''}`);
      return;
    case 'general-protected':
      err('general 场景始终存在，不能删除或改名（内容可以编辑）');
      return;
    case 'in-use': {
      const who = [...(r.agents as string[]).map((a) => `${a} 的当前场景`), ...(r.projects as string[]).map((p) => `项目 ${p} 固定的场景`)];
      err(`场景 ${r.scene} 仍被使用，不删除：${who.join('；')}`);
      return;
    }
    case 'invalid-tier':
      err(`档位不合法：${r.tier}（可选：${(r.tiers as string[]).join(', ')}）`);
      return;
    case 'mcp-missing':
      err(`MCP 定义库中没有 ${r.mcp}。先添加：skills mcp add ${r.mcp} ...`);
      return;
    case 'mcp-already':
      err(`场景 ${r.scene} 已启用 MCP ${r.mcp}`);
      return;
    case 'mcp-not-enabled':
      err(`场景 ${r.scene} 没有启用 MCP ${r.mcp}`);
      return;
    case 'needs-model-choice':
      err(`${r.agent} 当前模型 ${r.model} 在预设 ${r.preset} 中没有对应档位，未创建场景。选择其一后重试：--model-tier <lite|standard|pro|fast|max>（写成共享档位）或 --keep-model（把 ${r.model} 写成 ${r.agent} 的覆盖）`);
      return;
    case 'source-unreadable':
      err(`无法读取 ${r.file}（${r.reason}），未创建场景`);
      return;
    case 'agent-not-migrated':
      err(`${r.agent} 尚未纳入场景模型，不能写它的覆盖。先运行 skills migrate --apply`);
      return;
    default:
      err(`未完成：${r.status}`);
  }
}

const MCP_ACTION: Record<string, string> = { added: '加入定义库', reused: '复用定义库中的同名同内容定义', renamed: '定义库已有同名不同内容的定义，以新名字加入' };

export function renderSceneCapture(r: CaptureResult): void {
  if (r.status !== 'ok') return renderSceneWrite(r, '');
  log(`${r.applied ? '已从' : '将从'} ${r.from} 抓取场景 ${r.scene}${r.applied ? '' : '（预览）'}`);
  log(`  技能：${r.skills.join(', ') || '（无）'}`);
  if (r.unregistered.length) {
    log(`  未入库（不在注册表里，未加入场景）：${r.unregistered.map((s) => `${s.name}@${s.version}`).join(', ')}`);
    log('    先入库：skills import');
  }
  if (!r.mcp.length) log('  MCP：（无）');
  for (const m of r.mcp) log(`  MCP ${m.name}${m.server !== m.name ? `（投影名 ${m.server}）` : ''}：${MCP_ACTION[m.action]}`);
  const md = r.model;
  if (!md) log('  模型：（无）');
  else if (md.override) log(`  模型：${md.name}（写成 ${md.override} 的覆盖）`);
  else log(`  模型档位：${md.tier}${md.current ? `（当前模型 ${md.current}）` : ''}`);
  if (!r.applied) log('确认后执行：加 --apply');
}

export function renderSceneExport(r: SceneExportResult): void {
  if (r.status !== 'ok') return renderSceneWrite(r, '');
  if (r.notice) err(r.notice);
  if (r.out) log(`已导出场景 ${r.scene} 到 ${r.out}`);
  else log(r.text.replace(/\n$/, ''));
  err('MCP 定义中 env 与 headers 的值已清空，只保留键名；导入方需要补填');
  if (r.redacted.length) {
    const what = r.redacted.map((x) => `${x.mcp} 的 ${x.field === 'args' ? `参数 ${x.item}` : `地址查询参数 ${x.item}`}`).join('；');
    err(`检测到疑似密钥，已替换为 <redacted>：${what}。确认要原样导出时加 --allow-secrets`);
  }
  if (r.missingMcp.length) err(`场景引用了定义库中没有的 MCP，未导出：${r.missingMcp.join(', ')}`);
}

export function renderSceneImport(r: SceneImportResult): void {
  if (r.status === 'invalid-file') {
    err(`导入文件不合法，未写入：${r.reason}`);
    return;
  }
  if (r.status !== 'ok') return renderSceneWrite(r, IMPORT);
  log(`${r.applied ? '已导入' : '将导入'}场景 ${r.scene}${r.applied ? '' : '（预览）'}`);
  log(`  技能：${r.skills.join(', ') || '（无）'}`);
  if (r.missing.length) {
    log('  注册表中缺少这些技能（不会自动安装）：');
    for (const m of r.missing) log(`    ${m.name}${m.version ? `@${m.version}` : ''}：${m.hint}`);
  }
  if (!r.mcp.length) log('  MCP：（无）');
  for (const m of r.mcp) log(`  MCP ${m.name}${m.server !== m.name ? `（投影名 ${m.server}）` : ''}：${MCP_ACTION[m.action]}`);
  for (const f of r.refill) log(`  需要补填 ${f.mcp}：${f.items.join('、')}（用 skills mcp edit ${f.mcp} 设置）`);
  log(`  ${r.model ? `模型档位：${r.model.tier}` : '模型：（无）'}`);
  if (!r.applied) log('确认后执行：加 --apply');
}

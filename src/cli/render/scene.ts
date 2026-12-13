// scene 命令族的文字输出（scene-model 任务 4.1）。
import type { SceneListResult, SceneShowResult } from '../../sdk/index.js';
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
      err(`场景 ${r.scene} 已存在`);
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
    case 'agent-not-migrated':
      err(`${r.agent} 尚未纳入场景模型，不能写它的覆盖。先运行 skills migrate --apply`);
      return;
    default:
      err(`未完成：${r.status}`);
  }
}

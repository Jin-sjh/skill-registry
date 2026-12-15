// 工作台页（desktop-ui-v2 design D3、D7）：当前场景、每个 Agent 一行、场景切换的预览与确认、首次使用引导、迁移提示。
import { call, confirmDialog, esc, listHtml, state } from '../core.js';
import { importFlow } from './library.js';

let guideStage = null; // null | 'init' | 'import'：首次使用引导所处的步骤
let lastResultHtml = ''; // 上一次切换的逐 Agent 结果，渲染一次后清空

const FACET_LABEL = { write: '支持', declared: '待验证', absent: '不支持' };
const LINK_LABEL = { link: '链接', copy: '副本', 'copy-stale': '副本过期', dangling: '悬空', foreign: '外来', missing: '缺失' };

function linkSummary(links) {
  if (!links) return '—';
  if (links.error) return `读取失败：${esc(links.error)}`;
  if (links.errors && links.errors.length) return `无法解析：${esc(links.errors[0])}`;
  const counts = {};
  for (const e of links.entries || []) counts[e.state] = (counts[e.state] || 0) + 1;
  const parts = Object.entries(counts).map(([k, n]) => `${esc(LINK_LABEL[k] || k)} ${n}`);
  // 视图里有、但不在当前场景里的真实技能：单独提示，避免只显示“无技能”造成误解
  if ((links.unmanaged || []).length) parts.push(`未纳管 ${links.unmanaged.length} 个（需导入）`);
  return parts.length ? parts.join('、') : '无技能';
}

function sceneOfScope(d) {
  if (state.scope.kind === 'project') {
    const p = (d.projects.projects || []).find((x) => x.path === state.scope.path);
    return p && p.pinned ? { name: p.pinned, note: '项目固定' } : { name: d.overview.activeScene, note: '跟随全局' };
  }
  return { name: d.overview.activeScene, note: '全局' };
}

function agentRowsHtml(d) {
  const rows = d.agents
    .map((a) => {
      const facets = ['skills', 'mcp', 'model']
        .map((f) => `${{ skills: '技能', mcp: 'MCP', model: '模型' }[f]}：${esc(FACET_LABEL[a.facets[f]] || a.facets[f])}`)
        .join('；');
      return `<tr data-agent="${esc(a.name)}"><td>${esc(a.name)}</td><td>${a.detected ? '已检测到' : '未检测到'}</td><td>${a.detected ? esc(a.activeScene || '—') : '—'}</td><td>${a.detected ? linkSummary(a.links) : '—'}</td><td>${facets}</td></tr>`;
    })
    .join('');
  return `<table class="tbl" id="agent-rows"><thead><tr><th>Agent</th><th>状态</th><th>当前场景</th><th>技能链接</th><th>配置面</th></tr></thead><tbody>${rows}</tbody></table>`;
}

// 逐 Agent 的结果（预览与执行共用同一套渲染）
export function useResultHtml(r) {
  if (!r || !r.agents) return '';
  const groups = r.agents
    .map((g) => {
      if (g.status === 'error') return `<div class="agent-res err"><b>${esc(g.agent)}</b>：失败：${esc(g.error?.message || '未知错误')}</div>`;
      if (g.status === 'agent-not-migrated') return `<div class="agent-res"><b>${esc(g.agent)}</b>：该 Agent 尚未迁移到场景模型，已跳过</div>`;
      const sync = (g.sync?.actions || []).map((a) => a.message);
      const proj = (g.projection || []).flatMap((f) => [...(f.actions || []).map((m) => `${f.target}：${m}`), ...(f.warnings || []).map((m) => `警告：${m}`), ...(f.errors || []).map((m) => `错误：${m}`)]);
      const warns = (g.warnings || []).map((m) => `警告：${m}`);
      if (g.modelStatus === 'tier-unmapped') warns.push('警告：档位在该 Agent 的预设里没有对应模型，已跳过模型投影');
      const lines = [...sync, ...proj, ...warns];
      return `<div class="agent-res"><b>${esc(g.agent)}</b>${lines.length ? listHtml(lines) : '：无变化'}</div>`;
    })
    .join('');
  return groups;
}

export function migrationBannerHtml(d) {
  if (!d.migration) return '';
  return `<div class="banner warn" id="migration-banner"><div>${esc(d.migration)}</div><button type="button" class="btn" data-action="migrate-preview">查看迁移预览</button></div>`;
}

function guideHtml(d) {
  const detected = d.agents.filter((a) => a.detected).map((a) => a.name);
  return `<div class="card guide"><h3>首次使用</h3>
    <p>第一步：检测本机的 Agent，并创建配置与 <code>general</code> 场景。</p>
    <p>检测到：${detected.length ? esc(detected.join('、')) : '没有检测到任何 Agent（仍可继续，之后安装 Agent 时会自动识别）'}</p>
    <button type="button" class="btn" data-action="guide-init">创建配置与 general 场景</button></div>`;
}

function guideImportHtml(d) {
  const detected = d.agents.filter((a) => a.detected).map((a) => a.name);
  return `<div class="card guide"><h3>导入已有技能（可选）</h3>
    <p>把各 Agent 现有的技能复制进共享注册表。先预览，确认后才写入。</p>
    <div class="row"><button type="button" class="btn ghost" data-action="guide-import-preview"${detected.length ? '' : ' disabled'}>预览导入</button>
    <button type="button" class="btn ghost" data-action="guide-done">跳过，完成引导</button></div>
    <div id="import-preview"></div></div>`;
}

// 有未纳管技能时给出导入入口（与库页、首次引导共用同一个导入流程：先预览，确认后才写入）
function unmanagedHtml(d) {
  const n = (d.agents || []).reduce((sum, a) => sum + ((a.links && a.links.unmanaged) || []).length, 0);
  if (!n) return '';
  return `<div class="row"><p class="muted">视图里有 ${n} 个未纳管的技能，导入后才能由场景统一管理。</p><button type="button" class="btn" data-action="import-unmanaged">导入未纳管技能…</button></div>`;
}

export async function render() {
  const r = await call('workbench.state');
  if (!r.ok) throw new Error(r.error);
  const d = r.data;
  if (!d.configured) guideStage = 'init';
  if (guideStage === 'init') return guideHtml(d);
  if (guideStage === 'import') return guideImportHtml(d);
  const cur = sceneOfScope(d);
  let switcher = '';
  if (d.migrated) {
    const sc = await call('scene.list');
    if (!sc.ok) throw new Error(sc.error);
    const names = sc.data.scenes.map((s) => s.name);
    switcher = `<div class="row"><label class="field"><span>切换到场景</span><select id="switch-scene">${names.map((n) => `<option ${n === cur.name ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      <button type="button" class="btn" data-action="switch-preview">预览并切换</button></div>`;
  } else if (!d.migration) {
    switcher = '<p class="muted">还没有可切换的场景。</p>';
  } else {
    switcher = '<p class="muted">完成上面的迁移后才能切换场景。</p>';
  }
  const result = lastResultHtml ? `<div class="card" id="use-result"><h3>上一次切换的结果</h3>${lastResultHtml}</div>` : '';
  lastResultHtml = '';
  return `${migrationBannerHtml(d)}
    <div class="cards"><div class="card"><div class="k">当前场景（${esc(cur.note)}）</div><div class="v" id="cur-scene">${esc(cur.name)}</div></div>
    <div class="card"><div class="k">已检测到的 Agent</div><div class="v">${d.agents.filter((a) => a.detected).length}</div></div></div>
    ${switcher}${result}<h3 class="sec-h">Agent</h3>${agentRowsHtml(d)}${unmanagedHtml(d)}`;
}

async function switchFlow(refresh) {
  const scene = document.getElementById('switch-scene').value;
  const scope = state.scope.kind === 'project' ? 'project' : 'global';
  const prev = await call('workbench.use', { scene, dryRun: true, scope });
  if (!prev.ok) return;
  const ok = await confirmDialog({
    title: `切换到场景 ${scene}（${scope === 'project' ? '项目' : '全局'}）`,
    bodyHtml: `<p>将对下面每个 Agent 做以下改动，确认前不会写任何文件：</p>${useResultHtml(prev.data)}`,
    okLabel: '确认切换',
  });
  if (!ok) return;
  const done = await call('workbench.use', { scene, dryRun: false, scope });
  if (done.ok) lastResultHtml = useResultHtml(done.data);
  await refresh();
}

export async function migrateFlow(refresh) {
  const prev = await call('migrate.run', {});
  if (!prev.ok) return;
  if (prev.data.status === 'blocked') {
    await confirmDialog({ title: '迁移无法进行', bodyHtml: listHtml(prev.data.reasons.map((x) => x.message || JSON.stringify(x))), okLabel: '知道了', cancelLabel: '关闭' });
    return;
  }
  if (prev.data.status === 'nothing') return refresh();
  const body = `<p>将生成场景：${esc((prev.data.scenes || []).join('、') || '（无）')}</p>
    <p>将改写的 Agent 配置：</p>${listHtml((prev.data.agents || []).map((a) => `${a.agent}：${a.path}${a.created ? '（新建）' : ''}`))}
    <p>改写前的文件会备份在各配置文件旁，名为 <code>*.pre-scene-model.&lt;时间戳&gt;</code>；可用“回退迁移”恢复。</p>`;
  const ok = await confirmDialog({ title: '确认迁移到场景模型', bodyHtml: body, okLabel: '确认迁移' });
  if (!ok) return;
  const done = await call('migrate.run', { apply: true });
  if (done.ok) lastResultHtml = `<p>已迁移。生成场景：${esc((done.data.scenes || []).join('、'))}。改写前的文件已备份为 <code>*.pre-scene-model.&lt;时间戳&gt;</code>。</p>`;
  await refresh();
}

async function guideImportPreview() {
  const st = await call('workbench.state');
  if (!st.ok) return;
  const detected = st.data.agents.filter((a) => a.detected).map((a) => a.name);
  const parts = [];
  let total = 0;
  for (const agent of detected) {
    const r = await call('library.import', { agent, apply: false });
    if (!r.ok) continue;
    const todo = (r.data.plans || []).filter((p) => !p.exists);
    total += todo.length;
    parts.push(`<div class="agent-res"><b>${esc(agent)}</b>${todo.length ? listHtml(todo.map((p) => `${p.name}@${p.version}`)) : '：没有可导入的技能'}</div>`);
  }
  const box = document.getElementById('import-preview');
  box.innerHTML = `${parts.join('')}${total ? '<button type="button" class="btn" data-action="guide-import-apply">确认导入</button>' : ''}`;
}

async function guideImportApply(refresh) {
  const st = await call('workbench.state');
  if (!st.ok) return;
  for (const agent of st.data.agents.filter((a) => a.detected).map((a) => a.name)) {
    const r = await call('library.import', { agent, apply: true });
    if (!r.ok) return;
  }
  guideStage = null;
  lastResultHtml = '<p>已把检测到的 Agent 的现有技能导入注册表。</p>';
  await refresh();
}

export function mount(panel, { refresh }) {
  panel.onclick = async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    if (a === 'switch-preview') await switchFlow(refresh);
    else if (a === 'migrate-preview') await migrateFlow(refresh);
    else if (a === 'import-unmanaged') await importFlow(refresh);
    else if (a === 'guide-init') {
      const r = await call('workbench.init');
      if (r.ok) {
        guideStage = 'import';
        await refresh();
      }
    } else if (a === 'guide-import-preview') await guideImportPreview();
    else if (a === 'guide-import-apply') await guideImportApply(refresh);
    else if (a === 'guide-done') {
      guideStage = null;
      await refresh();
    }
  };
}

// 场景页（desktop-ui-v2 C2）：场景列表、四种创建方式、按面编辑（技能、MCP、档位）、固定与取消固定、导入与导出。
import { migrateFlow, migrationBannerHtml } from './workbench.js';
import { call, confirmDialog, esc, listHtml, showError, state } from '../core.js';

const TIERS = ['lite', 'standard', 'pro', 'fast', 'max'];
let selected = null; // 当前展开的场景
let createMode = 'empty';
let notice = ''; // 上一次操作的结果（渲染一次后清空）
let exportText = null; // { scene, text, redacted }
let importPreview = null; // { text, as, plan }

const sel = (id) => document.getElementById(id);
const val = (id) => (sel(id) ? sel(id).value.trim() : '');

function sceneListHtml(list) {
  const rows = list.scenes
    .map((s) => {
      const tags = [s.activeFor.length ? `当前：${s.activeFor.join('、')}` : '', s.overriddenBy.length ? `有覆盖：${s.overriddenBy.join('、')}` : ''].filter(Boolean).join('；');
      return `<tr data-scene="${esc(s.name)}" class="${s.name === selected ? 'sel' : ''}"><td><button type="button" class="link" data-action="open" data-name="${esc(s.name)}">${esc(s.name)}</button></td>
        <td>${s.skills.length}</td><td>${s.mcp.length}</td><td>${esc(s.model?.tier || s.model?.name || '—')}</td><td>${esc(tags || '—')}</td>
        <td class="acts"><button type="button" class="btn ghost" data-action="export" data-name="${esc(s.name)}">导出</button>
        <button type="button" class="btn ghost" data-action="rename" data-name="${esc(s.name)}">改名</button>
        <button type="button" class="btn ghost" data-action="remove" data-name="${esc(s.name)}"${s.name === 'general' ? ' disabled' : ''}>删除</button></td></tr>`;
    })
    .join('');
  return `<table class="tbl" id="scene-table"><thead><tr><th>场景</th><th>技能</th><th>MCP</th><th>档位</th><th>状态</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
}

function createHtml(list, agents) {
  const modes = [['empty', '空场景'], ['copy', '复制已有'], ['capture', '抓取 Agent 当前状态'], ['import', '导入文件']];
  const tabs = modes.map(([k, l]) => `<button type="button" class="btn ${createMode === k ? '' : 'ghost'}" data-action="mode" data-mode="${k}">${l}</button>`).join('');
  let form = '';
  if (createMode === 'empty') form = '<label class="field"><span>新场景名</span><input id="new-name"></label><button type="button" class="btn" data-action="create-empty">创建</button>';
  else if (createMode === 'copy')
    form = `<label class="field"><span>新场景名</span><input id="new-name"></label><label class="field"><span>复制自</span><select id="copy-from">${list.scenes.map((s) => `<option>${esc(s.name)}</option>`).join('')}</select></label><button type="button" class="btn" data-action="create-copy">创建</button>`;
  else if (createMode === 'capture')
    form = `<label class="field"><span>新场景名</span><input id="new-name"></label><label class="field"><span>来自 Agent</span><select id="cap-agent">${agents.map((a) => `<option>${esc(a)}</option>`).join('')}</select></label><button type="button" class="btn" data-action="capture-preview">预览抓取</button>`;
  else
    form = `<label class="field"><span>场景文件</span><input id="imp-file" type="file" accept=".json,.toml,.txt"></label><label class="field grow"><span>或粘贴内容</span><textarea id="imp-text" rows="4"></textarea></label><label class="field"><span>另存为（可选）</span><input id="imp-as"></label><button type="button" class="btn" data-action="import-preview">预览导入</button>`;
  return `<div class="card"><h3>新建场景</h3><div class="row">${tabs}</div><div class="row" id="create-form">${form}</div></div>`;
}

function skillSelect(all, have) {
  const opts = all.filter((n) => !have.includes(n));
  return opts.length ? `<select id="add-skill">${opts.map((n) => `<option>${esc(n)}</option>`).join('')}</select><button type="button" class="btn" data-action="skill-add">加入</button>` : '<span class="muted">注册表里没有更多技能</span>';
}

function mcpSelect(all, have) {
  const opts = all.filter((n) => !have.includes(n));
  return opts.length ? `<select id="add-mcp">${opts.map((n) => `<option>${esc(n)}</option>`).join('')}</select><button type="button" class="btn" data-action="mcp-add">启用</button>` : '<span class="muted">没有更多已注册的 MCP（到 MCP 页新增）</span>';
}

function pinHtml(d, name, projects) {
  if (state.scope.kind !== 'project') return '<p class="muted">固定场景作用于项目：先在上方范围条选择一个项目。</p>';
  const p = (projects || []).find((x) => x.path === state.scope.path);
  const pinned = p && p.pinned;
  if (pinned === name) return `<p>该项目已固定为此场景。</p><button type="button" class="btn ghost" data-action="unpin">取消固定</button>`;
  return `<p>${pinned ? `该项目当前固定为 ${esc(pinned)}。` : '该项目目前跟随全局场景。'}</p><button type="button" class="btn" data-action="pin">固定到此项目</button>`;
}

function detailHtml(d, all, projects) {
  const s = d.shared;
  const skills = s.skills.length
    ? `<ul class="plain">${s.skills.map((k) => `<li>${esc(k)} <button type="button" class="btn ghost" data-action="skill-remove" data-key="${esc(k)}">移除</button></li>`).join('')}</ul>`
    : '<p class="muted">没有技能</p>';
  const mcps = s.mcp.length
    ? `<ul class="plain">${s.mcp.map((k) => `<li>${esc(k)} <button type="button" class="btn ghost" data-action="mcp-remove" data-key="${esc(k)}">停用</button></li>`).join('')}</ul>`
    : '<p class="muted">没有 MCP</p>';
  const cur = s.model?.tier || '';
  const overrides = Object.entries(d.overrides || {}).map(([a, o]) => `${a}：${[o.skills ? `技能 ${o.skills.length}` : '', o.mcp ? `MCP ${o.mcp.length}` : '', o.model ? '模型' : ''].filter(Boolean).join('、')}`);
  return `<div class="card" id="scene-detail" data-scene="${esc(d.name)}"><h3>场景 ${esc(d.name)}</h3>
    <h4>技能</h4>${skills}<div class="row">${skillSelect(all.skills, s.skills.map((k) => k.split('@')[0]))}</div>
    <h4>MCP</h4>${mcps}<div class="row">${mcpSelect(all.mcp, s.mcp)}</div>
    <h4>模型档位</h4><div class="row"><select id="tier"><option value="">（未设置）</option>${TIERS.map((t) => `<option ${t === cur ? 'selected' : ''}>${t}</option>`).join('')}</select><button type="button" class="btn" data-action="tier-set">设置</button></div>
    ${overrides.length ? `<h4>各 Agent 的覆盖</h4>${listHtml(overrides)}` : ''}
    <h4>固定到项目</h4>${pinHtml(d, d.name, projects)}</div>`;
}

function exportHtml() {
  if (!exportText) return '';
  const red = exportText.redacted.length
    ? `<p>已遮盖 ${exportText.redacted.length} 处疑似密钥，接收方需要自行补上：</p>${listHtml(exportText.redacted.map((r) => `${r.mcp}：${r.field} 中的 ${r.item}`))}`
    : '<p class="muted">没有发现需要遮盖的密钥。</p>';
  const miss = exportText.missingMcp && exportText.missingMcp.length ? `<p>这些 MCP 在本机没有定义，未包含在导出内：${esc(exportText.missingMcp.join('、'))}</p>` : '';
  return `<div class="card" id="export-box"><h3>导出场景 ${esc(exportText.scene)}</h3>${red}${miss}<label class="field"><span>场景文件内容（复制保存为文件）</span><textarea id="export-text" rows="8" readonly>${esc(exportText.text)}</textarea></label><button type="button" class="btn ghost" data-action="export-close">关闭</button></div>`;
}

function importHtml() {
  if (!importPreview) return '';
  const p = importPreview.plan;
  const missing = p.missing.length ? `<p>注册表里缺少这些技能，导入后需要先安装：</p>${listHtml(p.missing.map((m) => `${m.name}${m.version ? '@' + m.version : ''}：${m.hint}`))}` : '';
  const refill = p.refill.length ? `<p>这些 MCP 的密钥已被遮盖，需要你补上：</p>${listHtml(p.refill.map((r) => `${r.mcp}：${r.items.join('、')}`))}` : '';
  const ACTION = { added: '新增', renamed: '同名但内容不同，改名为', reused: '本机已有相同定义，复用' };
  const mcpLines = p.mcp.length ? listHtml(p.mcp.map((m) => `${ACTION[m.action] || m.action} ${m.name}`)) : '';
  return `<div class="card" id="import-box"><h3>导入预览：${esc(p.scene)}</h3><p>技能 ${p.skills.length} 个，MCP ${p.mcp.length} 个${p.model ? `，档位 ${esc(p.model.tier)}` : ''}。</p>${mcpLines}${missing}${refill}
    <div class="row"><button type="button" class="btn" data-action="import-apply">确认导入</button><button type="button" class="btn ghost" data-action="import-cancel">取消</button></div></div>`;
}

async function load() {
  const [list, st, lib, mcp] = await Promise.all([call('scene.list'), call('workbench.state'), call('library.list'), call('mcp.list')]);
  for (const r of [list, st, lib, mcp]) if (!r.ok) throw new Error(r.error);
  const skills = [...new Set((lib.data.rows || []).map((r) => r.name))].sort();
  return { list: list.data, st: st.data, all: { skills, mcp: mcp.data.map((m) => m.name) } };
}

export async function render() {
  const { list, st, all } = await load();
  if (!st.migrated) return `${migrationBannerHtml(st)}<p class="muted">配置尚未迁移到场景模型，迁移后才能管理场景。</p>`;
  if (selected && !list.scenes.some((s) => s.name === selected)) selected = null;
  let detail = '';
  if (selected) {
    const sh = await call('scene.show', { name: selected });
    if (sh.ok) detail = detailHtml(sh.data, all, st.projects.projects);
  }
  const n = notice ? `<div class="card" id="scene-notice">${notice}</div>` : '';
  notice = '';
  const agents = st.agents.filter((a) => a.detected).map((a) => a.name);
  return `${n}${sceneListHtml(list)}${createHtml(list, agents)}${exportHtml()}${importHtml()}${detail}`;
}

async function afterCreate(name, refresh) {
  selected = name;
  notice = `<p>已创建场景 ${esc(name)}。</p>`;
  await refresh();
}

export function mount(panel, { refresh }) {
  panel.onclick = async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    const name = t.dataset.name;
    if (a === 'migrate-preview') {
      await migrateFlow(refresh);
      return;
    }
    if (a === 'open') {
      selected = name;
      return refresh();
    }
    if (a === 'mode') {
      createMode = t.dataset.mode;
      return refresh();
    }
    if (a === 'create-empty') {
      const n = val('new-name');
      const r = await call('scene.add', { name: n });
      if (r.ok) await afterCreate(n, refresh);
    } else if (a === 'create-copy') {
      const n = val('new-name');
      const r = await call('scene.add', { name: n, from: val('copy-from') });
      if (r.ok) await afterCreate(n, refresh);
    } else if (a === 'capture-preview') {
      const n = val('new-name');
      const fromAgent = val('cap-agent');
      const r = await call('scene.capture', { name: n, fromAgent });
      if (!r.ok) return;
      let tier;
      let keepModel = false;
      if (r.data.status === 'needs-model-choice') {
        const ok = await confirmDialog({
          title: '无法判断模型档位',
          bodyHtml: `<p>${esc(r.data.agent)} 当前的模型 ${esc(r.data.model)} 不在预设 ${esc(r.data.preset)} 里。选择一个档位，或保留具体模型名：</p><label class="field"><span>档位</span><select id="cap-tier"><option value="">（不设置档位）</option>${TIERS.map((x) => `<option>${x}</option>`).join('')}</select></label><label class="field"><span><input type="checkbox" id="cap-keep"> 把具体模型名作为该 Agent 的覆盖保留</span></label>`,
          okLabel: '继续预览',
        });
        if (!ok) return;
        tier = val('cap-tier') || undefined;
        keepModel = Boolean(sel('cap-keep') && sel('cap-keep').checked);
        if (!tier && !keepModel) {
          showError('请选择一个档位，或勾选“保留具体模型名”。');
          return;
        }
      }
      const prev = tier || keepModel ? await call('scene.capture', { name: n, fromAgent, modelTier: tier, keepModel }) : r;
      if (!prev.ok) return;
      const p = prev.data;
      const body = `<p>将创建场景 ${esc(n)}，来自 ${esc(fromAgent)}：</p>${listHtml([`技能 ${p.skills.length} 个：${p.skills.join('、') || '无'}`, `MCP ${p.mcp.length} 个`, p.model ? `模型：${JSON.stringify(p.model)}` : '不含模型'])}${p.unregistered.length ? `<p>这些技能不在注册表里，将被跳过：${esc(p.unregistered.map((u) => u.name).join('、'))}</p>` : ''}`;
      if (!(await confirmDialog({ title: '确认抓取', bodyHtml: body, okLabel: '确认创建' }))) return;
      const done = await call('scene.capture', { name: n, fromAgent, modelTier: tier, keepModel, apply: true });
      if (done.ok) await afterCreate(n, refresh);
    } else if (a === 'import-preview') {
      let text = sel('imp-text').value;
      const f = sel('imp-file').files && sel('imp-file').files[0];
      if (f) text = await f.text();
      if (!text.trim()) return call('scene.import', { text: '' }).then(() => {});
      const as = val('imp-as') || undefined;
      const r = await call('scene.import', { text, as });
      if (r.ok) {
        importPreview = { text, as, plan: r.data };
        await refresh();
      }
    } else if (a === 'import-apply') {
      const r = await call('scene.import', { text: importPreview.text, as: importPreview.as, apply: true });
      if (r.ok) {
        const n = r.data.scene;
        importPreview = null;
        await afterCreate(n, refresh);
      }
    } else if (a === 'import-cancel') {
      importPreview = null;
      await refresh();
    } else if (a === 'export') {
      const r = await call('scene.export', { name });
      if (r.ok) {
        exportText = { scene: name, text: r.data.text, redacted: r.data.redacted || [], missingMcp: r.data.missingMcp };
        await refresh();
      }
    } else if (a === 'export-close') {
      exportText = null;
      await refresh();
    } else if (a === 'rename') {
      const ok = await confirmDialog({ title: `改名：${name}`, bodyHtml: '<label class="field"><span>新名称</span><input id="rename-to"></label>', okLabel: '改名' });
      if (!ok) return;
      const to = val('rename-to');
      const r = await call('scene.rename', { from: name, to });
      if (r.ok) {
        if (selected === name) selected = to;
        await refresh();
      }
    } else if (a === 'remove') {
      const ok = await confirmDialog({ title: `删除场景 ${name}`, bodyHtml: '<p>只删除场景定义，不删除任何技能文件。正在被 Agent 或项目使用的场景会被拒绝。</p>', okLabel: '删除' });
      if (!ok) return;
      const r = await call('scene.remove', { name });
      if (r.ok) {
        if (selected === name) selected = null;
        await refresh();
      }
    } else if (a === 'skill-add') {
      const r = await call('scene.addSkill', { scene: selected, skill: val('add-skill') });
      if (r.ok) await refresh();
    } else if (a === 'skill-remove') {
      const r = await call('scene.removeSkill', { scene: selected, skill: t.dataset.key.split('@')[0] });
      if (r.ok) await refresh();
    } else if (a === 'mcp-add') {
      const r = await call('scene.addMcp', { name: selected, mcp: val('add-mcp') });
      if (r.ok) await refresh();
    } else if (a === 'mcp-remove') {
      const r = await call('scene.removeMcp', { name: selected, mcp: t.dataset.key });
      if (r.ok) await refresh();
    } else if (a === 'tier-set') {
      const tier = val('tier');
      if (!tier) return;
      const r = await call('scene.setModel', { name: selected, tier });
      if (r.ok) await refresh();
    } else if (a === 'pin' || a === 'unpin') {
      const params = a === 'pin' ? { scene: selected, scope: 'project' } : { unpin: true, scope: 'project' };
      const prev = await call('workbench.use', { ...params, dryRun: true });
      if (!prev.ok) return;
      const lines = (prev.data.agents || []).map((g) => (g.status === 'error' ? `${g.agent}：失败：${g.error?.message}` : g.status === 'ok' ? `${g.agent}：${(g.projection || []).length} 个目标文件` : `${g.agent}：已跳过`));
      const ok = await confirmDialog({ title: a === 'pin' ? `固定 ${selected} 到该项目` : '取消固定', bodyHtml: `<p>确认前不写任何文件。项目视图将：</p>${listHtml(lines)}`, okLabel: '确认' });
      if (!ok) return;
      const done = await call('workbench.use', { ...params, dryRun: false });
      if (done.ok) {
        notice = `<p>${a === 'pin' ? '已固定' : '已取消固定'}。</p>`;
        await refresh();
      }
    }
  };
}

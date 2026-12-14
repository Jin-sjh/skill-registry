// Agent 与设置页（desktop-ui-v2 C4）：每个 Agent 的检测状态与路径、各配置面支持情况、覆盖路径；同步方式、模式、档位预设、共享注册表。
import { call, confirmDialog, esc, showError } from '../core.js';

let agent = null; // 设置作用的 Agent
let notice = '';
const FACET = { write: '支持写入', declared: '已声明，待验证', absent: '不支持' };
const val = (id) => (document.getElementById(id) ? document.getElementById(id).value.trim() : '');

function agentsTable(list) {
  const rows = list
    .map((a) => {
      const mcp = a.mcp ? `${a.mcp.file}（${a.mcp.format}）` : '—';
      const model = a.model ? `${a.model.kind}${a.model.file ? '：' + a.model.file : ''}` : '—';
      const facets = ['skills', 'mcp', 'model'].map((f) => `${{ skills: '技能', mcp: 'MCP', model: '模型' }[f]}：${FACET[a.facets[f]] || a.facets[f]}`).join('；');
      const paths = ['skills', 'mcp', 'model']
        .filter((f) => a.facets[f] !== 'absent')
        .map((f) => `<button type="button" class="btn ghost" data-action="path" data-agent="${esc(a.name)}" data-facet="${f}">改${{ skills: '技能目录', mcp: 'MCP 文件', model: '模型文件' }[f]}</button>`)
        .join('');
      return `<tr data-agent="${esc(a.name)}"><td>${esc(a.name)}${a.skipped ? '<span class="tag">迁移时已排除</span>' : ''}</td><td>${a.detected ? '已检测到' : '未检测到'}${a.configured ? '，已配置' : ''}</td>
        <td class="sub">${esc(a.viewDir)}</td><td class="sub">${esc(mcp)}</td><td class="sub">${esc(model)}</td><td>${esc(a.tierPreset)}</td><td>${esc(facets)}</td><td class="acts">${paths}</td></tr>`;
    })
    .join('');
  return `<table class="tbl" id="agent-table"><thead><tr><th>Agent</th><th>状态</th><th>技能目录</th><th>MCP 文件</th><th>模型</th><th>档位预设</th><th>配置面</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
}

function settingsHtml(values, detected) {
  const sel = (id, opts, cur) => `<select id="${id}">${opts.map((o) => `<option ${String(o) === String(cur) ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  const presets = [...new Set(Object.keys(values).filter((k) => k.startsWith('tiers.')).map((k) => k.split('.')[1]))];
  const tiers = presets.map((p) => `${p}：${Object.entries(values).filter(([k]) => k.startsWith(`tiers.${p}.`)).map(([k, v]) => `${k.split('.')[2]}=${v}`).join('、')}`);
  return `<div class="card" id="settings-card"><h3>设置</h3>
    <div class="row"><label class="field"><span>作用于 Agent</span>${sel('set-agent', detected, agent)}</label></div>
    <div class="row"><label class="field"><span>模式</span>${sel('set-mode', ['lenient', 'strict'], values.mode)}</label>
    <label class="field"><span>同步方式</span>${sel('set-link', ['symlink', 'copy', 'auto'], values.link)}</label>
    <label class="field"><span>共享注册表</span>${sel('set-share', ['true', 'false'], values['share-registry'])}</label>
    <label class="field"><span>档位预设</span>${sel('set-preset', presets, values['tier-preset'])}</label>
    <button type="button" class="btn" data-action="save-settings">保存</button></div>
    <h4>档位预设内容（只读）</h4><ul class="plain">${tiers.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>`;
}

export async function render() {
  const [ag, st] = await Promise.all([call('agents.list'), call('workbench.state')]);
  for (const r of [ag, st]) if (!r.ok) throw new Error(r.error);
  const detected = ag.data.agents.filter((a) => a.detected).map((a) => a.name);
  if (!agent || !detected.includes(agent)) agent = detected.includes(st.data.agent) ? st.data.agent : detected[0] || st.data.agent;
  const s = await call('settings.get', { agent });
  if (!s.ok) throw new Error(s.error);
  const n = notice ? `<div class="card" id="agents-notice">${notice}</div>` : '';
  notice = '';
  return `${n}${agentsTable(ag.data.agents)}${settingsHtml(s.data.values, detected.length ? detected : [agent])}`;
}

export function mount(panel, { refresh }) {
  panel.onchange = async (e) => {
    if (e.target.id === 'set-agent') {
      agent = e.target.value;
      await refresh();
    }
  };
  panel.onclick = async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    if (t.dataset.action === 'save-settings') {
      const pairs = [['mode', val('set-mode')], ['link', val('set-link')], ['share-registry', val('set-share')], ['tier-preset', val('set-preset')]];
      const cur = (await call('settings.get', { agent })).data?.values || {};
      let changed = 0;
      for (const [key, value] of pairs) {
        if (String(cur[key]) === value) continue;
        const r = await call('settings.set', { agent, key, value });
        if (!r.ok) {
          // 重新读取让页面回到真实值，再把原因显示出来（render 会先清掉错误条）
          await refresh();
          showError(r.error);
          return;
        }
        changed += 1;
      }
      notice = changed ? `<p>已保存 ${changed} 项设置（${esc(agent)}）。</p>` : '<p>没有改动。</p>';
      await refresh();
    } else if (t.dataset.action === 'path') {
      const { agent: a, facet } = t.dataset;
      const ok = await confirmDialog({
        title: `覆盖 ${a} 的${{ skills: '技能目录', mcp: 'MCP 文件', model: '模型文件' }[facet]}`,
        bodyHtml: `<p>填写绝对路径。技能目录必须已存在；MCP 与模型文件所在的目录必须已存在。</p><label class="field"><span>路径</span><input id="path-input"></label>`,
        okLabel: '保存',
      });
      if (!ok) return;
      const r = await call('agents.setPath', { agent: a, facet, path: val('path-input') });
      if (!r.ok) return; // 失败：保留当前页面与错误条，设置不变
      notice = `<p>已设置 ${esc(a)} 的覆盖路径。</p>`;
      await refresh();
    }
  };
}

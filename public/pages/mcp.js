// MCP 页（desktop-ui-v2 C3）：共享 MCP 定义库的增删改；被场景引用时拒绝删除并列出引用，强制删除需要二次确认。
import { call, confirmDialog, esc, listHtml, showError } from '../core.js';

let editing = null; // null | { name?: string }：表单状态（name 缺省为新增）
let notice = '';
const val = (id) => (document.getElementById(id) ? document.getElementById(id).value.trim() : '');
const lines = (id) => (document.getElementById(id) ? document.getElementById(id).value.split('\n').map((l) => l.trim()).filter(Boolean) : []);

// “KEY=VALUE”逐行解析；缺等号的行报错
function pairs(id, label) {
  const out = {};
  for (const l of lines(id)) {
    const i = l.indexOf('=');
    if (i <= 0) throw new Error(`${label}：“${l}”不是 键=值 的格式。`);
    out[l.slice(0, i).trim()] = l.slice(i + 1);
  }
  return out;
}
const pairText = (o) => Object.entries(o || {}).map(([k, v]) => `${k}=${v}`).join('\n');

function tableHtml(list, usedBy) {
  if (!list.length) return '<p class="muted">还没有 MCP 定义。</p>';
  const rows = list
    .map((m) => `<tr data-mcp="${esc(m.name)}"><td>${esc(m.name)}</td><td>${esc(m.type)}</td><td class="sub">${esc(m.detail)}</td><td>${esc((usedBy[m.name] || []).join('、') || '—')}</td>
      <td class="acts"><button type="button" class="btn ghost" data-action="edit" data-name="${esc(m.name)}">编辑</button><button type="button" class="btn ghost" data-action="remove" data-name="${esc(m.name)}">删除</button></td></tr>`)
    .join('');
  return `<table class="tbl" id="mcp-table"><thead><tr><th>名称</th><th>类型</th><th>命令或地址</th><th>被这些场景启用</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
}

function formHtml(list) {
  if (!editing) return '<div class="row"><button type="button" class="btn" data-action="new">新增 MCP</button></div>';
  const cur = editing.name ? list.find((m) => m.name === editing.name)?.def || {} : {};
  const type = cur.type || 'stdio';
  return `<div class="card" id="mcp-form"><h3>${editing.name ? `编辑 ${esc(editing.name)}` : '新增 MCP'}</h3>
    <div class="row"><label class="field"><span>名称</span><input id="f-name" value="${esc(cur.name || '')}" ${editing.name ? 'disabled' : ''}></label>
    <label class="field"><span>类型</span><select id="f-type"><option ${type === 'stdio' ? 'selected' : ''}>stdio</option><option ${type === 'remote' ? 'selected' : ''}>remote</option></select></label>
    <label class="field grow"><span>说明（可选）</span><input id="f-desc" value="${esc(cur.description || '')}"></label></div>
    <p class="muted">密钥不要直接写进值里：把真实密钥放在系统环境变量中，这里只填引用方式；导出场景时环境变量与请求头的值会被清空。</p>
    <div class="row" data-for="stdio"><label class="field grow"><span>命令（stdio）</span><input id="f-command" value="${esc(cur.command || '')}"></label>
    <label class="field grow"><span>参数（每行一个）</span><textarea id="f-args" rows="3">${esc((cur.args || []).join('\n'))}</textarea></label></div>
    <div class="row" data-for="stdio"><label class="field grow"><span>环境变量（每行一条，键=值）</span><textarea id="f-env" rows="3">${esc(pairText(cur.env))}</textarea></label></div>
    <div class="row" data-for="remote"><label class="field grow"><span>地址（remote，http 或 https）</span><input id="f-url" value="${esc(cur.url || '')}"></label>
    <label class="field grow"><span>请求头（每行一条，键=值）</span><textarea id="f-headers" rows="3">${esc(pairText(cur.headers))}</textarea></label></div>
    <div class="row"><button type="button" class="btn" data-action="save">保存</button><button type="button" class="btn ghost" data-action="cancel">取消</button></div></div>`;
}

export async function render() {
  const [mcp, sc] = await Promise.all([call('mcp.list'), call('scene.list')]);
  for (const r of [mcp, sc]) if (!r.ok) throw new Error(r.error);
  const usedBy = {};
  for (const s of sc.data.scenes) for (const m of s.mcp) (usedBy[m] = usedBy[m] || []).push(s.name);
  const n = notice ? `<div class="card" id="mcp-notice">${notice}</div>` : '';
  notice = '';
  return `${n}${tableHtml(mcp.data, usedBy)}${formHtml(mcp.data)}`;
}

function readForm() {
  const type = val('f-type');
  const def = { name: val('f-name'), type };
  const desc = val('f-desc');
  if (desc) def.description = desc;
  if (type === 'stdio') {
    def.command = val('f-command');
    const args = lines('f-args');
    if (args.length) def.args = args;
    const env = pairs('f-env', '环境变量');
    if (Object.keys(env).length) def.env = env;
  } else {
    def.url = val('f-url');
    const headers = pairs('f-headers', '请求头');
    if (Object.keys(headers).length) def.headers = headers;
  }
  return def;
}

export function mount(panel, { refresh }) {
  const syncType = () => {
    const t = val('f-type');
    panel.querySelectorAll('[data-for]').forEach((el) => {
      el.hidden = el.dataset.for !== t;
    });
  };
  syncType();
  panel.onchange = (e) => {
    if (e.target.id === 'f-type') syncType();
  };
  panel.onclick = async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    if (a === 'new') {
      editing = {};
      await refresh();
    } else if (a === 'edit') {
      editing = { name: t.dataset.name };
      await refresh();
    } else if (a === 'cancel') {
      editing = null;
      await refresh();
    } else if (a === 'save') {
      let def;
      try {
        def = readForm();
      } catch (err) {
        showError(err.message);
        return;
      }
      let r;
      if (editing.name) {
        // 编辑：类型切换时，另一类型的字段显式清空，避免残留
        const patch = { ...def };
        delete patch.name;
        // 清空文本框要真正清空：当前类型的列表/映射字段缺省时显式置空
        if (def.type === 'stdio') {
          patch.args ??= [];
          patch.env ??= {};
        } else patch.headers ??= {};
        const before = (await call('mcp.list')).data?.find((m) => m.name === editing.name)?.def;
        if (before && before.type !== def.type) for (const k of ['command', 'args', 'env', 'url', 'headers']) if (!(k in patch)) patch[k] = k === 'args' ? [] : k === 'env' || k === 'headers' ? {} : '';
        if (!('description' in patch)) patch.description = '';
        r = await call('mcp.edit', { name: editing.name, patch });
      } else r = await call('mcp.add', { def });
      if (r.ok) {
        notice = `<p>已保存 ${esc(def.name || editing.name)}。</p>`;
        editing = null;
        await refresh();
      }
    } else if (a === 'remove') {
      const name = t.dataset.name;
      if (!(await confirmDialog({ title: `删除 MCP ${name}`, bodyHtml: '<p>只删除这个定义。如果有场景启用了它，会先拒绝并列出这些场景。</p>', okLabel: '删除' }))) return;
      const r = await call('mcp.remove', { name });
      if (r.ok) {
        notice = `<p>已删除 ${esc(name)}。</p>`;
        return refresh();
      }
      if (r.data && r.data.status === 'referenced') {
        const refs = r.data.references.map((x) => (x.agent ? `场景 ${x.scene}（${x.agent} 的覆盖）` : `场景 ${x.scene}`));
        const ok = await confirmDialog({ title: `${name} 仍被场景启用`, bodyHtml: `<p>强制删除会同时从这些场景里摘掉它：</p>${listHtml(refs)}<p>这一步不能撤销。</p>`, okLabel: '强制删除并摘掉引用' });
        if (!ok) return;
        const f = await call('mcp.remove', { name, force: true });
        if (f.ok) notice = `<p>已删除 ${esc(name)}，并从 ${f.data.removedReferences ? f.data.removedReferences.length : 0} 处引用中摘掉。</p>`;
      }
      await refresh();
    }
  };
}

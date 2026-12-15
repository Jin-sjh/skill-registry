// 技能库页（desktop-ui-v2 C3）：技能表、来源与订阅、安装/导入/检查更新/卸载（均先预览后确认）、孤立版本（只读清单）。
import { call, confirmDialog, esc, listHtml, showNotice } from '../core.js';

let detail = null; // 展开的技能名
let updateEntries = null; // 最近一次检查更新的结果
let notice = '';

const STATE_LABEL = { link: '链接', copy: '副本', 'copy-stale': '副本过期', dangling: '悬空', foreign: '外来', missing: '缺失' };
const UPD_LABEL = { changed: '内容有变化', 'new-version': '有新版本', unchanged: '已是最新', unreachable: '无法访问来源', 'no-source': '没有来源记录', zip: 'ZIP 来源不支持检查' };
const val = (id) => (document.getElementById(id) ? document.getElementById(id).value.trim() : '');
const sourceText = (s) => (s ? `${s.kind}：${s.location}${s.ref && s.ref !== 'HEAD' ? '@' + s.ref : ''}` : '（未记录）');

function tableHtml(rows) {
  if (!rows.length) return '<p class="muted">注册表里还没有技能。可以在下方安装，或在工作台的首次引导里导入各 Agent 现有的技能。</p>';
  const body = rows
    .map((r) => {
      const agents = r.agents.map((a) => `${a.agent}：${STATE_LABEL[a.state] || a.state}`);
      return `<tr data-skill="${esc(r.name)}" data-version="${esc(r.version)}"><td><button type="button" class="link" data-action="why" data-name="${esc(r.name)}">${esc(r.name)}</button></td><td>${esc(r.version)}</td>
        <td class="sub">${esc(sourceText(r.source))}</td><td>${esc(r.scenes.join('、') || '—')}</td><td>${esc(agents.join('；') || '—')}</td>
        <td class="acts"><button type="button" class="btn ghost" data-action="uninstall" data-target="${esc(r.name)}@${esc(r.version)}">卸载</button></td></tr>`;
    })
    .join('');
  return `<table class="tbl" id="skill-table"><thead><tr><th>技能</th><th>版本</th><th>来源</th><th>所在场景</th><th>各 Agent 视图</th><th></th></tr></thead><tbody>${body}</tbody></table>`;
}

function whyHtml(w) {
  if (!w || w.status !== 'ok') return '';
  const vs = w.versions.map((v) => `${v.version}：${sourceText(v.source)}${v.dependsOn.length ? `；依赖 ${v.dependsOn.join('、')}` : ''}`);
  const subs = w.subscriptions.length ? w.subscriptions.map((x) => `${x.kind === 'project' ? '项目' : x.owner}：场景 ${x.scene} 选中 ${x.version}${x.implicit ? '（宽松模式隐式包含）' : ''}`) : ['没有场景订阅它'];
  const deps = w.dependents.length ? `<p>被这些技能依赖：${esc(w.dependents.map((d) => `${d.name}@${d.version}（${d.range}）`).join('、'))}</p>` : '';
  return `<div class="card" id="why-box"><h3>${esc(w.name)}</h3><h4>版本与来源</h4>${listHtml(vs)}<h4>谁在订阅</h4>${listHtml(subs)}${deps}<button type="button" class="btn ghost" data-action="why-close">关闭</button></div>`;
}

function updateHtml() {
  if (!updateEntries) return '';
  const rows = updateEntries
    .map((e) => {
      const can = e.state === 'changed' || e.state === 'new-version';
      return `<tr><td>${esc(e.name)}</td><td>${esc(e.version)}${e.newVersion ? ' → ' + esc(e.newVersion) : ''}</td><td>${esc(UPD_LABEL[e.state] || e.state)}${e.reason ? '：' + esc(e.reason) : ''}</td>
        <td class="acts">${can ? `<button type="button" class="btn" data-action="update" data-name="${esc(e.name)}">更新</button>` : ''}</td></tr>`;
    })
    .join('');
  return `<div class="card" id="update-box"><h3>检查更新结果</h3><table class="tbl"><thead><tr><th>技能</th><th>版本</th><th>状态</th><th></th></tr></thead><tbody>${rows}</tbody></table><button type="button" class="btn ghost" data-action="update-close">关闭</button></div>`;
}

function orphansHtml(list) {
  const body = list.length
    ? `<table class="tbl" id="orphan-table"><thead><tr><th>技能</th><th>版本</th><th>位置</th><th>大小</th></tr></thead><tbody>${list.map((o) => `<tr><td>${esc(o.name)}</td><td>${esc(o.version)}</td><td class="sub">${esc(o.path)}</td><td>${esc(String(o.bytes))} 字节</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">没有孤立版本。</p>';
  return `<div class="card" id="orphans"><h3>孤立版本（只读）</h3><p class="muted">没有被任何场景选中的版本。这里只列出，不提供删除；要清理请逐个卸载并确认。</p>${body}</div>`;
}

function installHtml() {
  return `<div class="card"><h3>安装技能</h3><div class="row"><label class="field grow"><span>来源（本地目录、ZIP、github:owner/repo）</span><input id="inst-source"></label>
    <button type="button" class="btn ghost" data-action="pick">选择目录…</button><button type="button" class="btn" data-action="install-preview">预览安装</button>
    <button type="button" class="btn ghost" data-action="check-update">检查更新</button>
    <button type="button" class="btn ghost" data-action="import-existing">导入已有技能</button></div></div>`;
}

export async function render() {
  const [lib, orph, st] = await Promise.all([call('library.list'), call('library.orphans'), call('workbench.state')]);
  for (const r of [lib, orph, st]) if (!r.ok) throw new Error(r.error);
  let why = '';
  if (detail) {
    const w = await call('library.why', { name: detail });
    if (w.ok) why = whyHtml(w.data);
  }
  const n = notice ? `<div class="card" id="lib-notice">${notice}</div>` : '';
  notice = '';
  const errs = (lib.data.errors || []).length ? `<div class="banner warn">${esc(lib.data.errors.join('；'))}</div>` : '';
  return `${n}${errs}${tableHtml(lib.data.rows)}${why}${updateHtml()}${installHtml()}${orphansHtml(orph.data)}`;
}

function installPreviewBody(d) {
  const lines = d.skills.map((s) => `${s.name}@${s.version}：${{ new: '新增', exists: '已存在（不重复写入）', conflict: '同版本但内容不同（会被拒绝）', duplicate: '来源内重复' }[s.state] || s.state}${s.scripts.length ? `；含可执行脚本：${s.scripts.join('、')}` : ''}`);
  const warn = d.skills.some((s) => s.scripts.length) ? '<p><b>注意：</b>这些技能带有可执行脚本，安装后 Agent 可能运行它们，请确认来源可信。</p>' : '';
  return `<p>将安装到注册表：</p>${listHtml(lines)}${warn}`;
}

async function installFlow(refresh) {
  const source = val('inst-source');
  if (!source) return;
  let prev = await call('library.install', { source });
  if (!prev.ok) return;
  let skills;
  if (prev.data.status === 'need-selection') {
    const ok = await confirmDialog({
      title: '选择要安装的技能',
      bodyHtml: `<p>来源里有多个技能，勾选要安装的：</p>${prev.data.skills.map((s, i) => `<label class="check"><input type="checkbox" class="pick" value="${esc(s.name)}" ${i === 0 ? 'checked' : ''}> ${esc(s.name)}@${esc(s.version)}</label>`).join('')}`,
      okLabel: '继续预览',
    });
    if (!ok) return;
    skills = [...document.querySelectorAll('#confirm .pick')].filter((c) => c.checked).map((c) => c.value);
    if (!skills.length) return;
    prev = await call('library.install', { source, skills });
    if (!prev.ok) return;
  }
  const ok = await confirmDialog({ title: '确认安装', bodyHtml: installPreviewBody(prev.data), okLabel: '确认安装' });
  if (!ok) return;
  const done = await call('library.install', skills ? { source, skills, apply: true } : { source, apply: true });
  if (done.ok) notice = `<p>已安装：${esc((done.data.installed || []).join('、') || '（没有新增）')}。</p>`;
  await refresh();
}

// 导入各 Agent 技能目录里已有、但不在注册表里的技能：先预览，确认后写入
export async function importFlow(refresh) {
  const st = await call('workbench.state');
  if (!st.ok) return;
  const agents = st.data.agents.filter((a) => a.detected).map((a) => a.name);
  const parts = [];
  let total = 0;
  for (const agent of agents) {
    const r = await call('library.import', { agent });
    if (!r.ok) return;
    const todo = (r.data.plans || []).filter((p) => !p.exists);
    total += todo.length;
    parts.push(`<p><b>${esc(agent)}</b></p>${todo.length ? listHtml(todo.map((p) => `${p.name}@${p.version}`)) : '<p class="muted">没有可导入的技能</p>'}`);
  }
  if (!total) {
    showNotice('没有可导入的技能。');
    await refresh();
    return;
  }
  if (!(await confirmDialog({ title: '确认导入已有技能', bodyHtml: `<p>将把这些技能复制进注册表：</p>${parts.join('')}`, okLabel: '确认导入' }))) return;
  for (const agent of agents) {
    const done = await call('library.import', { agent, apply: true });
    if (!done.ok) return;
  }
  showNotice(`已导入 ${total} 个技能。`);
  await refresh();
}

async function uninstallFlow(target, refresh) {
  // 预览本身不写文件；有订阅者时预览也会带出订阅信息，执行时必须 force
  const prev = await call('library.uninstall', { target });
  if (!prev.ok) return;
  const p = prev.data;
  let force = false;
  if (p.subscribers.length) {
    const subs = p.subscribers.map((s) => `${s.scope === 'project' ? '项目' : s.agent}：场景 ${s.scene}${s.implicit ? '（宽松模式下隐式包含）' : ''}`);
    const ok = await confirmDialog({ title: `${target} 仍被订阅`, bodyHtml: `<p>下面的场景仍选中它。强制卸载后这些场景会找不到它：</p>${listHtml(subs)}`, okLabel: '仍然卸载', cancelLabel: '取消' });
    if (!ok) return;
    force = true;
  }
  const body = `<p>将卸载 ${esc(target)}：</p>${listHtml([`删除目录 ${p.dir}`, `备份到 ${p.backup}（预计位置，以完成后的提示为准）`, ...p.links.map((l) => `移除 ${l.agent} 视图里的 ${l.path}`)])}`;
  if (!(await confirmDialog({ title: '确认卸载', bodyHtml: body, okLabel: '确认卸载' }))) return;
  const done = await call('library.uninstall', { target, apply: true, force });
  if (done.ok) notice = `<p>已卸载 ${esc(target)}，备份在 ${esc(done.data.backup || p.backup)}。</p>`;
  await refresh();
}

async function updateFlow(name, refresh) {
  const e = updateEntries.find((x) => x.name === name);
  const body = `<p>将更新 ${esc(name)}：${esc(e.version)}${e.newVersion ? ' → ' + esc(e.newVersion) : '（同版本内容有变化）'}</p>${e.scripts && e.scripts.length ? `<p><b>注意：</b>来源里带有可执行脚本：${esc(e.scripts.join('、'))}</p>` : ''}`;
  if (!(await confirmDialog({ title: '确认更新', bodyHtml: body, okLabel: '确认更新' }))) return;
  const r = await call('library.update', { name, apply: true });
  if (r.ok) {
    notice = `<p>已更新 ${esc(name)}。</p>`;
    updateEntries = null;
  }
  await refresh();
}

export function mount(panel, { refresh }) {
  panel.onclick = async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    if (a === 'why') {
      detail = t.dataset.name;
      await refresh();
    } else if (a === 'why-close') {
      detail = null;
      await refresh();
    } else if (a === 'pick') {
      const r = await window.api.pickDirectory();
      if (r.ok) document.getElementById('inst-source').value = r.data.path;
    } else if (a === 'install-preview') await installFlow(refresh);
    else if (a === 'import-existing') await importFlow(refresh);
    else if (a === 'uninstall') await uninstallFlow(t.dataset.target, refresh);
    else if (a === 'check-update') {
      const r = await call('library.update', {});
      if (r.ok) {
        updateEntries = r.data.entries;
        await refresh();
      }
    } else if (a === 'update') await updateFlow(t.dataset.name, refresh);
    else if (a === 'update-close') {
      updateEntries = null;
      await refresh();
    }
  };
}

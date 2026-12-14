// 健康与备份页（desktop-ui-v2 C4）：健康检查、一键修复（只做安全项，先备份）、备份列表与恢复预览。
import { call, confirmDialog, esc, listHtml } from '../core.js';

let agent = null;
let fixResult = null;
let notice = '';
const LEVEL = { ok: '正常', warn: '警告', error: '错误' };
const KIND = { view: '视图', mcp: 'MCP 文件', model: '模型文件', uninstall: '卸载', update: '更新' };

function itemsHtml(rep) {
  const rows = rep.items
    .map((i) => `<tr class="lvl-${esc(i.level)}" data-level="${esc(i.level)}"><td>${esc(LEVEL[i.level] || i.level)}</td><td>${esc(i.message)}${i.path ? `<div class="sub">${esc(i.path)}</div>` : ''}</td><td>${i.fix ? (i.fix === 'relink' ? '可重建链接' : '可重新复制') : ''}</td></tr>`)
    .join('');
  const s = rep.summary;
  const dep = rep.findings.length ? `<h4>依赖扫描</h4>${listHtml(rep.findings.map((f) => `${f.skill}@${f.version} 提到但未声明：${f.suggested.join('、')}`))}` : '';
  return `<p id="summary">正常 ${s.ok}，警告 ${s.warn}，错误 ${s.error}</p><table class="tbl" id="health-table"><thead><tr><th>级别</th><th>内容</th><th>修复</th></tr></thead><tbody>${rows}</tbody></table>${dep}`;
}

function fixHtml() {
  if (!fixResult) return '';
  const f = fixResult;
  const lines = f.fixed.map((x) => `${x.name}@${x.version}（${x.scope === 'project' ? '项目' : '全局'}）：${x.was === 'dangling' ? '重建链接' : '重新复制'}${x.ok ? '' : '，失败'}${x.overwritten ? '；覆盖了过期副本里的改动' : ''}`);
  return `<div class="card" id="fix-result"><h3>修复结果</h3>${lines.length ? listHtml(lines) : '<p>没有可自动修复的项。</p>'}${f.backups.length ? `<p>视图已先备份到：</p>${listHtml(f.backups.map((b) => b.backup))}` : ''}<p>复查：正常 ${f.after.summary.ok}，警告 ${f.after.summary.warn}，错误 ${f.after.summary.error}</p></div>`;
}

function backupsHtml(list) {
  if (!list.length) return '<p class="muted">没有备份。</p>';
  const rows = list
    .map((b) => `<tr data-backup="${esc(b.id)}"><td>${b.index}</td><td>${esc(KIND[b.kind] || b.kind)}</td><td>${esc(b.target)}</td><td>${esc(b.createdAt)}</td><td class="sub">${esc(b.restoreTo)}</td><td class="acts"><button type="button" class="btn ghost" data-action="restore" data-id="${esc(b.id)}">恢复…</button></td></tr>`)
    .join('');
  return `<table class="tbl" id="backup-table"><thead><tr><th>#</th><th>类型</th><th>对象</th><th>时间</th><th>恢复到</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
}

export async function render() {
  const st = await call('workbench.state');
  if (!st.ok) throw new Error(st.error);
  const detected = st.data.agents.filter((a) => a.detected).map((a) => a.name);
  if (!agent || !detected.includes(agent)) agent = detected.includes(st.data.agent) ? st.data.agent : detected[0] || st.data.agent;
  const [chk, bk] = await Promise.all([call('health.check', { agent }), call('backups.list', { agent })]);
  for (const r of [chk, bk]) if (!r.ok) throw new Error(r.error);
  const n = notice ? `<div class="card" id="health-notice">${notice}</div>` : '';
  notice = '';
  const hasFix = chk.data.items.some((i) => i.fix);
  return `${n}<div class="row"><label class="field"><span>检查的 Agent</span><select id="health-agent">${detected.map((a) => `<option ${a === agent ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label>
    <button type="button" class="btn" data-action="fix"${hasFix ? '' : ' disabled'}>一键修复</button><button type="button" class="btn ghost" data-action="recheck">重新检查</button></div>
    ${itemsHtml(chk.data)}${fixHtml()}<h3 class="sec-h">备份</h3>${backupsHtml(bk.data)}`;
}

export function mount(panel, { refresh }) {
  panel.onchange = async (e) => {
    if (e.target.id === 'health-agent') {
      agent = e.target.value;
      fixResult = null;
      await refresh();
    }
  };
  panel.onclick = async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    if (a === 'recheck') {
      fixResult = null;
      await refresh();
    } else if (a === 'fix') {
      const chk = await call('health.check', { agent });
      if (!chk.ok) return;
      const todo = chk.data.items.filter((i) => i.fix).map((i) => `${i.name || i.id}：${i.fix === 'relink' ? '重建链接' : '用注册表内容重新复制'}（${i.path || ''}）`);
      const body = `<p>一键修复只做下面这些，不删除内容，也不改配置与注册表。修复前会先备份对应视图：</p>${listHtml(todo)}<p>“重新复制”会用注册表里的内容覆盖过期副本；如果你直接改过副本里的文件，改动会进入备份。</p>`;
      if (!(await confirmDialog({ title: '确认一键修复', bodyHtml: body, okLabel: '确认修复' }))) return;
      const r = await call('health.fix', { agent });
      if (r.ok) fixResult = r.data;
      await refresh();
    } else if (a === 'restore') {
      const prev = await call('backups.restore', { ref: t.dataset.id, agent });
      if (!prev.ok) return;
      const p = prev.data;
      if (p.status === 'conflict') {
        await confirmDialog({ title: '无法恢复', bodyHtml: `<p>${esc(p.message)}</p>`, okLabel: '知道了', cancelLabel: '关闭' });
        return;
      }
      const body = `<p>将恢复到 <code>${esc(p.target)}</code>${p.targetExists ? '，该位置现有内容会被替换' : ''}。</p>${p.current ? `<h4>当前内容（将被替换）</h4>${listHtml(p.current) || '<p class="muted">（空）</p>'}` : ''}${p.incoming ? `<h4>备份里的内容</h4>${listHtml(p.incoming) || '<p class="muted">（空）</p>'}` : ''}`;
      if (!(await confirmDialog({ title: '确认恢复', bodyHtml: body, okLabel: '确认恢复' }))) return;
      const r = await call('backups.restore', { ref: t.dataset.id, agent, apply: true });
      if (r.ok) notice = `<p>已恢复到 ${esc(p.target)}。</p>${listHtml(r.data.lines || [])}`;
      await refresh();
    }
  };
}

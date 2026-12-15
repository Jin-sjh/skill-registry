// 入口：导航、范围条、渲染与失败兜底（desktop-ui-v2 design D2、D4、D5）。
import { call, clearError, currentRoot, esc, showError, state } from './core.js';
import * as agents from './pages/agents.js';
import * as health from './pages/health.js';
import * as library from './pages/library.js';
import * as mcp from './pages/mcp.js';
import * as scenes from './pages/scenes.js';
import * as workbench from './pages/workbench.js';

const PAGES = {
  workbench: ['工作台', workbench],
  scenes: ['场景', scenes],
  library: ['技能库', library],
  mcp: ['MCP', mcp],
  agents: ['Agent 与设置', agents],
  health: ['健康与备份', health],
};

const ICONS = {
  workbench: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  scenes: '<path d="M4 6h10"/><path d="M18 6h2"/><circle cx="16" cy="6" r="2"/><path d="M4 12h2"/><path d="M10 12h10"/><circle cx="8" cy="12" r="2"/><path d="M4 18h12"/><circle cx="18" cy="18" r="2"/>',
  library: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  mcp: '<path d="M9 3v5"/><path d="M15 3v5"/><path d="M6 8h12v4a6 6 0 0 1-12 0z"/><path d="M12 18v3"/>',
  agents: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  health: '<path d="M3 12h4l3 8 4-16 3 8h4"/>',
};

let projects = [];

async function loadProjects() {
  const r = await call('projects.list', { projectRoot: '' });
  projects = r.ok ? r.data.projects : [];
  if (state.scope.kind === 'project' && !projects.some((p) => p.path === state.scope.path)) state.scope = { kind: 'global' };
}

function renderScopebar() {
  const bar = document.getElementById('scopebar');
  const opts = ['<option value="">全局</option>']
    .concat(projects.map((p) => `<option value="${esc(p.path)}" ${state.scope.kind === 'project' && state.scope.path === p.path ? 'selected' : ''}>${esc(p.path)}${p.exists ? '' : '（路径不存在）'}</option>`))
    .join('');
  const cur = projects.find((p) => state.scope.kind === 'project' && p.path === state.scope.path);
  const pin = state.scope.kind === 'project' ? `<span class="scope-pin">${cur && cur.pinned ? `固定场景：${esc(cur.pinned)}` : '跟随全局'}</span>` : '';
  bar.innerHTML = `<label class="scope-label">范围</label><select id="scopeSelect" aria-label="范围">${opts}</select>${pin}<button type="button" class="btn ghost" data-scope-add>添加项目</button>${state.scope.kind === 'project' ? '<button type="button" class="btn ghost" data-scope-remove>移除项目</button>' : ''}`;
}

let renderSeq = 0; // 渲染序号：较早开始、较晚返回的渲染结果作废，避免旧数据盖住新数据

async function render() {
  const panel = document.getElementById('panel');
  const seq = ++renderSeq;
  const [title, page] = PAGES[state.view];
  try {
    const html = await page.render();
    if (seq !== renderSeq) return;
    panel.innerHTML = `<h2 class="panel-h">${esc(title)}</h2>${html}`;
    if (page.mount) page.mount(panel, { refresh });
  } catch (e) {
    if (seq !== renderSeq) return;
    const reason = e instanceof Error ? e.message : String(e);
    panel.innerHTML = `<h2 class="panel-h">${esc(title)}</h2><div class="load-failed"><p>加载失败：${esc(reason)}</p><button type="button" class="btn" data-retry>重试</button></div>`;
    showError(reason);
  }
}

async function refresh() {
  await loadProjects();
  renderScopebar();
  await render();
}

function renderNav() {
  const nav = document.getElementById('nav');
  nav.innerHTML = Object.entries(PAGES)
    .map(([v, [label]]) => `<button type="button" data-view="${v}"><svg class="nav-ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[v]}</svg><span>${esc(label)}</span></button>`)
    .join('');
  nav.addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    state.view = b.dataset.view;
    clearError();
    markNav();
    render();
  });
}

function markNav() {
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));
}

async function onScopeClick(e) {
  if (e.target.closest('[data-scope-add]')) {
    const picked = await window.api.pickDirectory();
    if (!picked || !picked.ok) return;
    const r = await call('projects.add', { path: picked.data.path, projectRoot: '' });
    if (r.ok) state.scope = { kind: 'project', path: r.data.path };
    await refresh();
  } else if (e.target.closest('[data-scope-remove]')) {
    const r = await call('projects.remove', { path: state.scope.path, projectRoot: '' });
    if (r.ok) state.scope = { kind: 'global' };
    await refresh();
  }
}

function init() {
  renderNav();
  markNav();
  document.getElementById('scopebar').addEventListener('click', onScopeClick);
  document.getElementById('scopebar').addEventListener('change', (e) => {
    if (e.target.id !== 'scopeSelect') return;
    state.scope = e.target.value ? { kind: 'project', path: e.target.value } : { kind: 'global' };
    clearError();
    refresh();
  });
  document.getElementById('errorbar').addEventListener('click', (e) => {
    if (e.target.closest('[data-dismiss-error]')) clearError();
  });
  document.getElementById('panel').addEventListener('click', (e) => {
    if (e.target.closest('[data-retry]')) {
      clearError();
      refresh();
    }
  });
  // 后台检查发现外部改动时重新渲染；正在输入或有对话框打开时不打断，留给用户下次切换
  window.api.onStateChanged?.(() => {
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
    if (document.querySelector('dialog[open]')) return;
    render();
  });
  refresh();
}

init();

'use strict';

const state = {
  view: 'overview',
  projectRoot: localStorage.getItem('sr_projectRoot') || '',
  pendingLog: null,
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]),
  );
}

async function call(method, params = {}) {
  const merged = { ...params };
  if (state.projectRoot) merged.projectRoot = state.projectRoot;
  return window.api.call(method, merged);
}

function flash(text, cls) {
  state.pendingLog = `<div class="log flash"><span class="${cls || 'o'}">${esc(text)}</span></div>`;
}

// 导航图标：内联 SVG（stroke 取当前文字色），不引用外部资源。
const ICONS = {
  overview: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  init: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 21h16"/>',
  skills: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  harness: '<path d="M4 6h10"/><path d="M18 6h2"/><circle cx="16" cy="6" r="2"/><path d="M4 12h2"/><path d="M10 12h10"/><circle cx="8" cy="12" r="2"/><path d="M4 18h12"/><circle cx="18" cy="18" r="2"/>',
  mcp: '<path d="M9 3v5"/><path d="M15 3v5"/><path d="M6 8h12v4a6 6 0 0 1-12 0z"/><path d="M12 18v3"/>',
  doctor: '<path d="M3 12h4l3 8 4-16 3 8h4"/>',
};
function icon(name) {
  return `<svg class="nav-ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

function logLines(lines, cls) {
  return (lines || []).map((l) => `<div class="${cls || ''}">${esc(l)}</div>`).join('');
}

// ---------- 视图 -----------

async function viewOverview() {
  // getAgents 失败不影响其余内容：Agent 区块降级为只显示当前 Agent。
  const [st, ag] = await Promise.all([call('getState'), call('getAgents').catch(() => null)]);
  const d = st.data;
  const agentInfo = ag && ag.ok && ag.data && Array.isArray(ag.data.agents) ? ag.data : null;
  const sceneOpts = d.scenes.map((s) => `<option ${s === d.activeScene ? 'selected' : ''}>${esc(s)}</option>`).join('');
  const modeOpts = ['lenient', 'strict'].map((m) => `<option ${m === d.mode ? 'selected' : ''}>${esc(m)}</option>`).join('');
  const linkOpts = ['symlink', 'copy'].map((m) => `<option ${m === d.link ? 'selected' : ''}>${esc(m)}</option>`).join('');
  return `
    <h2 class="panel-h">概览</h2>
    <div class="cards">
      <div class="card"><div class="k">当前 Agent</div><div class="v">${esc(d.agent)}</div>${agentInfo ? `<div class="k">${esc(SOURCE_LABELS[agentInfo.source] || '')}</div>` : ''}</div>
      <div class="card"><div class="k">当前场景</div><div class="v">${esc(d.activeScene)}</div></div>
      <div class="card"><div class="k">激活 Harness</div><div class="v">${d.activeHarness ? esc(d.activeHarness) : '（无）'}</div></div>
      <div class="card"><div class="k">项目目录</div><div class="v">${d.projectRoot ? esc(d.projectRoot) : '（未检测到）'}</div></div>
      <div class="card"><div class="k">场景数</div><div class="v">${d.scenes.length}</div></div>
      <div class="card"><div class="k">Harness 数</div><div class="v">${Object.keys(d.harnesses).length}</div></div>
      <div class="card"><div class="k">MCP 定义</div><div class="v">${d.mcpCount}</div></div>
    </div>
    <div class="section">
      <h3>快捷设置</h3>
      <div class="row">
        <div class="group">
          <label class="field">场景<select id="ov_scene">${sceneOpts}</select></label>
          <button class="btn ghost" data-action="setScene">切换场景</button>
        </div>
        <div class="group">
          <label class="field">模式<select id="ov_mode">${modeOpts}</select></label>
          <button class="btn ghost" data-action="setMode">设置模式</button>
        </div>
        <div class="group">
          <label class="field">链接<select id="ov_link">${linkOpts}</select></label>
          <button class="btn ghost" data-action="setLink">设置链接</button>
        </div>
        <div class="group">
          <label class="inline"><input type="checkbox" id="ov_share" ${d.shareRegistry ? 'checked' : ''}/> 共享注册表</label>
          <button class="btn ghost" data-action="setShare">设置</button>
        </div>
      </div>
      ${agentControls(agentInfo)}
    </div>`;
}

const SOURCE_LABELS = {
  detected: '已检测到（未固定）',
  remembered: '你选择的',
  explicit: '由环境变量或参数指定',
  default: '默认',
};

// Agent 切换区：显式指定时禁用并说明原因；没有 agents 列表时不显示。
function agentControls(info) {
  if (!info) return '';
  const locked = info.source === 'explicit';
  const opts = info.agents
    .map(
      (a) =>
        `<option value="${esc(a.name)}" data-installed="${a.installed ? '1' : '0'}" data-current="${a.current ? '1' : '0'}" ${a.current ? 'selected' : ''}>${esc(a.name)}（${a.installed ? '已检测到' : '未检测到目录'}）</option>`,
    )
    .join('');
  return `
      <div class="row divided">
        <div class="group">
          <label class="field wide">Agent<select id="ov_agent" ${locked ? 'disabled' : ''}>${opts}</select></label>
          <button class="btn" data-action="setAgent" ${locked ? 'disabled' : ''}>切换并重启</button>
        </div>
        ${locked ? '<span class="tip flat">当前 Agent 由命令行参数或环境变量指定；去掉该指定后才能在这里切换。</span>' : ''}
      </div>`;
}

async function viewInit() {
  return `
    <h2 class="panel-h">初始化 / 吸入注册表</h2>
    <div class="tip">扫描已安装的技能视图，将含 SKILL.md 的目录吸入统一注册表（真源）。预览模式不改动任何文件。</div>
    <div class="section">
      <div class="row">
        <label class="inline"><input type="checkbox" id="init_apply"/> 应用（不勾=预览）</label>
        <label class="inline"><input type="checkbox" id="init_proj"/> 仅当前项目</label>
        <button class="btn" data-action="init">运行</button>
      </div>
    </div>`;
}

async function viewSkills() {
  const r = await call('listSkills');
  const d = r.data;
  const sceneOpts = (await call('getState')).data.scenes
    .map((s) => `<option>${esc(s)}</option>`).join('');
  const regRows = d.registry
    .map(
      (s) =>
        `<tr><td>${esc(s.name)}</td><td>${esc(s.version)}</td><td><span class="tag ${s.subscribed ? 'on' : ''}">${s.subscribed ? '已订阅' : '未订阅'}</span></td></tr>`,
    )
    .join('');
  const effRows = d.effective.map((s) => `<tr><td>${esc(s.name)}</td><td>${esc(s.version)}</td><td>${esc(s.scope)}</td></tr>`).join('');
  return `
    <h2 class="panel-h">技能</h2>
    <div class="section">
      <h3>注册表技能（${d.registry.length}）</h3>
      <table><thead><tr><th>名称</th><th>版本</th><th>订阅</th></tr></thead><tbody>${regRows}</tbody></table>
    </div>
    <div class="section">
      <h3>生效技能视图（${d.effective.length}）</h3>
      <table><thead><tr><th>名称</th><th>版本</th><th>作用域</th></tr></thead><tbody>${effRows}</tbody></table>
      ${d.warnings.length ? `<div class="log">${logLines(d.warnings, 'w')}</div>` : ''}
    </div>
    <div class="section">
      <h3>添加订阅</h3>
      <div class="row">
        <label class="field" style="min-width:200px">名称<input id="sk_name" placeholder="name@version"/></label>
        <label class="field">场景<select id="sk_scene">${sceneOpts}</select></label>
        <label class="inline"><input type="checkbox" id="sk_proj"/> 项目级</label>
        <button class="btn" data-action="addSkill">添加</button>
      </div>
      <h3>移除订阅</h3>
      <div class="row">
        <label class="field" style="min-width:200px">名称<input id="rm_name" placeholder="name@version"/></label>
        <label class="field">场景<select id="rm_scene">${sceneOpts}</select></label>
        <label class="inline"><input type="checkbox" id="rm_proj"/> 项目级</label>
        <button class="btn danger" data-action="removeSkill">移除</button>
      </div>
    </div>
    <div class="section">
      <h3>同步视图</h3>
      <div class="row">
        <label class="inline"><input type="checkbox" id="sy_prune"/> prune</label>
        <label class="inline"><input type="checkbox" id="sy_dry"/> dry-run</label>
        <label class="inline"><input type="checkbox" id="sy_global"/> 仅全局</label>
        <label class="inline"><input type="checkbox" id="sy_project"/> 仅项目</label>
        <button class="btn" data-action="sync">执行同步</button>
      </div>
    </div>
    <div class="section">
      <h3>定位与诊断</h3>
      <div class="row">
        <label class="field" style="min-width:200px">技能名<input id="why_name" placeholder="name"/></label>
        <button class="btn" data-action="why">为何安装</button>
        <button class="btn ghost" data-action="doctor">运行诊断</button>
      </div>
    </div>`;
}

async function viewHarness() {
  const [hl, mc] = await Promise.all([call('harnessList'), call('mcpList')]);
  const harnesses = hl.data.harnesses;
  const mcpOpts = mc.data.map((m) => `<option>${esc(m.name)}</option>`).join('');
  const sceneOpts = (await call('getState')).data.scenes.map((s) => `<option>${esc(s)}</option>`).join('');
  const cards = harnesses
    .map((h) => {
      const mcpTags = (h.mcp || [])
        .map(
          (m) =>
            `<span class="tag on">${esc(m)} <a href="#" data-action="harnessRmMcp" data-name="${esc(h.name)}" data-mcp="${esc(m)}">×</a></span>`,
        )
        .join(' ');
      return `
      <div class="harness-card">
        <h4>${esc(h.name)} ${h.name === hl.data.active ? '<span class="tag on">激活</span>' : ''}</h4>
        <div class="sub">场景: ${esc(h.scene)} · 模型: ${h.model ? esc(h.model) : '（未设）'} · MCP: ${mcpTags || '（无）'}</div>
        <div class="row" style="margin-top:10px">
          <label class="field" style="min-width:150px">场景<select id="hscene_${esc(h.name)}">${sceneOpts}</select></label>
          <button class="btn ghost" data-action="harnessSetScene" data-name="${esc(h.name)}">设场景</button>
          <label class="field" style="min-width:150px">模型<input id="hmodel_${esc(h.name)}" value="${h.model ? esc(h.model) : ''}"/></label>
          <button class="btn ghost" data-action="harnessSetModel" data-name="${esc(h.name)}">设模型</button>
          <label class="field" style="min-width:150px">加 MCP<select id="hmcp_${esc(h.name)}">${mcpOpts}</select></label>
          <button class="btn ghost" data-action="harnessAddMcp" data-name="${esc(h.name)}">添加</button>
          <label class="inline"><input type="checkbox" id="hdry_${esc(h.name)}"/> dry-run</label>
          <button class="btn" data-action="harnessUse" data-name="${esc(h.name)}">切换</button>
          <button class="btn ghost" data-action="harnessRestore" data-name="${esc(h.name)}">回滚</button>
          <button class="btn danger" data-action="harnessRemove" data-name="${esc(h.name)}">删除</button>
        </div>
      </div>`;
    })
    .join('');
  return `
    <h2 class="panel-h">Harness 环境预设</h2>
    <div class="section">
      <h3>新建</h3>
      <div class="row">
        <label class="field" style="min-width:160px">名称<input id="hn_name"/></label>
        <label class="field">场景<select id="hn_scene">${sceneOpts}</select></label>
        <button class="btn" data-action="harnessCreate">创建</button>
      </div>
    </div>
    <div class="section">
      <h3>现有（${harnesses.length}）</h3>
      ${cards || '<div class="muted">暂无 harness</div>'}
    </div>`;
}

async function viewMcp() {
  const r = await call('mcpList');
  const rows = r.data
    .map(
      (m) =>
        `<tr><td>${esc(m.name)}</td><td><span class="tag">${esc(m.type)}</span></td><td class="sub">${esc(m.detail)}</td><td><button class="btn danger" data-action="mcpRemove" data-name="${esc(m.name)}">删除</button></td></tr>`,
    )
    .join('');
  return `
    <h2 class="panel-h">MCP 定义库</h2>
    <div class="section">
      <h3>已注册（${r.data.length}）</h3>
      <table><thead><tr><th>名称</th><th>类型</th><th>详情</th><th></th></tr></thead><tbody>${rows}</tbody></table>
    </div>
    <div class="section">
      <h3>新增</h3>
      <div class="row">
        <label class="field" style="min-width:160px">名称<input id="m_name"/></label>
        <label class="field">类型<select id="m_type"><option value="stdio">stdio</option><option value="remote">remote</option></select></label>
      </div>
      <div class="row">
        <label class="field" style="min-width:220px">command<input id="m_cmd" placeholder="npx"/></label>
        <label class="field" style="min-width:220px">args（逗号分隔）<input id="m_args" placeholder="-y,@x/y"/></label>
      </div>
      <div class="row">
        <label class="field" style="min-width:300px">env（每行 KEY=VAL）<textarea id="m_env" rows="2"></textarea></label>
        <label class="field" style="min-width:300px">headers（每行 KEY=VAL）<textarea id="m_headers" rows="2"></textarea></label>
      </div>
      <div class="row">
        <label class="field" style="min-width:300px">url（remote）<input id="m_url"/></label>
        <label class="field" style="min-width:220px">描述<input id="m_desc"/></label>
        <button class="btn" data-action="mcpAdd">添加</button>
      </div>
    </div>`;
}

async function viewDoctor() {
  const r = await call('doctor');
  const items = (r.data.findings || []).map(
    (f) => `<div class="log"><div class="o">● ${esc(f.label)}</div>${logLines(f.lines)}</div>`,
  ).join('');
  return `<h2 class="panel-h">诊断</h2>${items || '<div class="muted">无发现</div>'}`;
}

const VIEWS = {
  overview: viewOverview,
  init: viewInit,
  skills: viewSkills,
  harness: viewHarness,
  mcp: viewMcp,
  doctor: viewDoctor,
};

async function render() {
  const panel = document.getElementById('panel');
  let head = '';
  if (state.pendingLog) {
    head = state.pendingLog;
    state.pendingLog = null;
  }
  panel.innerHTML = head + (await VIEWS[state.view]());
}

// ---------- 操作派发 -----------

function parseKV(text) {
  const out = {};
  (text || '').split('\n').forEach((line) => {
    const i = line.indexOf('=');
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  });
  return out;
}

async function onAction(e) {
  const t = e.target.closest('[data-action]');
  if (!t) return;
  const a = t.dataset.action;
  const name = t.dataset.name;
  const val = (id) => document.getElementById(id)?.value;
  try {
    if (a === 'setScene') {
      const r = await call('setScene', { scene: val('ov_scene') });
      flash(r.ok ? `已切换场景 ${val('ov_scene')}` : `错误: ${r.error}`, r.ok ? 'o' : 'e');
    } else if (a === 'setMode') {
      await call('setMode', { mode: val('ov_mode') });
      flash(`模式已设为 ${val('ov_mode')}`);
    } else if (a === 'setLink') {
      await call('setLink', { link: val('ov_link') });
      flash(`链接方式已设为 ${val('ov_link')}`);
    } else if (a === 'setShare') {
      await call('setShareRegistry', { value: document.getElementById('ov_share').checked });
      flash('已更新共享注册表设置');
    } else if (a === 'setAgent') {
      const sel = document.getElementById('ov_agent');
      const target = sel.value;
      if (sel.selectedOptions[0]?.dataset.current === '1') {
        flash('已是当前 Agent，无需切换');
      } else {
        const installed = sel.selectedOptions[0]?.dataset.installed === '1';
        let msg = `切换到 ${target} 并重启应用？
不同 Agent 的技能与配置数据相互独立，切换后看到的是 ${target} 自己的数据。`;
        if (!installed) msg += `

注意：未检测到 ${target} 的目录，切换后可能是一份空白数据。`;
        if (!confirm(msg)) return;
        // 确认后立即禁用页面上的所有操作（含导航与项目目录），避免重启过程中的误操作；
        // 没有重启（出错、无需切换）时再恢复，因为导航和项目目录不在会被重绘的面板里。
        const locked = [...document.querySelectorAll('button, select, input')].filter((el) => !el.disabled);
        locked.forEach((el) => { el.disabled = true; });
        const tip = document.createElement('div');
        tip.className = 'tip';
        tip.textContent = '正在重启应用，请稍候…';
        document.getElementById('panel').prepend(tip);
        const unlock = () => { locked.forEach((el) => { el.disabled = false; }); tip.remove(); };
        let r;
        try {
          r = await call('setAgent', { name: target });
        } catch (err) {
          unlock();
          throw err;
        }
        if (r.ok && r.data && r.data.restart) return; // 保持禁用，等待应用重启
        unlock();
        flash(r.ok ? '已是当前 Agent，无需切换' : `错误: ${r.error}`, r.ok ? 'o' : 'e');
      }
    } else if (a === 'init') {
      const r = await call('init', { apply: document.getElementById('init_apply').checked, projectOnly: document.getElementById('init_proj').checked });
      flash('初始化完成，见下方日志');
      state.pendingLog = `<div class="log">${logLines(r.data.logs)}</div>`;
      await render();
      return;
    } else if (a === 'addSkill') {
      const r = await call('addSkill', { name: val('sk_name'), scene: val('sk_scene'), project: document.getElementById('sk_proj').checked });
      flash(r.ok ? '已添加订阅' : `错误: ${r.error}`, r.ok ? 'o' : 'e');
    } else if (a === 'removeSkill') {
      const r = await call('removeSkill', { name: val('rm_name'), scene: val('rm_scene'), project: document.getElementById('rm_proj').checked });
      flash(r.ok ? '已移除订阅' : `错误: ${r.error}`, r.ok ? 'o' : 'e');
    } else if (a === 'sync') {
      const r = await call('sync', {
        prune: document.getElementById('sy_prune').checked,
        dryRun: document.getElementById('sy_dry').checked,
        globalOnly: document.getElementById('sy_global').checked,
        projectOnly: document.getElementById('sy_project').checked,
      });
      state.pendingLog = `<div class="log">${logLines(r.data.logs)}${logLines(r.data.warnings, 'w')}${logLines(r.data.errors, 'e')}<div class="o">${esc(r.data.summary)}</div></div>`;
      await render();
      return;
    } else if (a === 'why') {
      const r = await call('why', { name: val('why_name') });
      const hits = r.data.hits.map((h) => `${h.name}@${h.version} [${h.scope}] <- ${h.sourceConfig || h.dir}`).join('\n');
      state.pendingLog = `<div class="log">${hits ? logLines(hits.split('\n')) : '<div class="w">未找到该技能的安装记录</div>'}</div>`;
      await render();
      return;
    } else if (a === 'doctor') {
      state.view = 'doctor';
      setActiveNav();
      await render();
      return;
    } else if (a === 'harnessCreate') {
      const r = await call('harnessAdd', { name: val('hn_name'), scene: val('hn_scene') });
      flash(r.ok ? `已创建 harness ${val('hn_name')}` : `错误: ${r.error}`, r.ok ? 'o' : 'e');
    } else if (a === 'harnessRemove') {
      await call('harnessRemove', { name });
      flash(`已删除 harness ${name}`);
    } else if (a === 'harnessSetScene') {
      await call('harnessSetScene', { name, scene: val(`hscene_${name}`) });
      flash(`harness ${name} 场景已更新`);
    } else if (a === 'harnessSetModel') {
      await call('harnessSetModel', { name, model: val(`hmodel_${name}`) });
      flash(`harness ${name} 模型已更新`);
    } else if (a === 'harnessAddMcp') {
      const r = await call('harnessAddMcp', { name, mcpName: val(`hmcp_${name}`) });
      flash(r.ok ? `harness ${name} 已添加 MCP` : `错误: ${r.error}`, r.ok ? 'o' : 'e');
    } else if (a === 'harnessRmMcp') {
      e.preventDefault();
      await call('harnessRemoveMcp', { name, mcpName: t.dataset.mcp });
      flash(`harness ${name} 已移除 MCP ${t.dataset.mcp}`);
    } else if (a === 'harnessUse') {
      const r = await call('harnessUse', { name, dryRun: document.getElementById(`hdry_${name}`).checked });
      const blocks = (r.data.steps || []).map((s) => {
        const lines = [...(s.actions || []), ...(s.logs || [])];
        return `<div class="o">▸ ${esc(s.label)}</div>${logLines(lines)}${logLines(s.warnings, 'w')}${logLines(s.errors, 'e')}`;
      }).join('');
      state.pendingLog = `<div class="log">${blocks || esc(r.error || '完成')}</div>`;
      await render();
      return;
    } else if (a === 'harnessRestore') {
      const r = await call('harnessRestore', { name });
      state.pendingLog = `<div class="log">${logLines(r.data.logs)}</div>`;
      await render();
      return;
    } else if (a === 'mcpAdd') {
      const type = val('m_type');
      const r = await call('mcpAdd', {
        name: val('m_name'),
        type,
        command: val('m_cmd') || undefined,
        args: val('m_args') ? val('m_args').split(',').map((s) => s.trim()).filter(Boolean) : undefined,
        env: parseKV(val('m_env')) || undefined,
        headers: parseKV(val('m_headers')) || undefined,
        url: val('m_url') || undefined,
        description: val('m_desc') || undefined,
      });
      flash(r.ok ? `已添加 MCP ${val('m_name')}` : `错误: ${r.error}`, r.ok ? 'o' : 'e');
    } else if (a === 'mcpRemove') {
      await call('mcpRemove', { name });
      flash(`已删除 MCP ${name}`);
    } else {
      return;
    }
  } catch (err) {
    flash(`异常: ${err.message}`, 'e');
  }
  await render();
}

// ---------- 启动 -----------

function setActiveNav() {
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));
}

function init() {
  const navItems = [
    ['overview', '概览'],
    ['init', '初始化'],
    ['skills', '技能'],
    ['harness', 'Harness'],
    ['mcp', 'MCP'],
    ['doctor', '诊断'],
  ];
  const nav = document.getElementById('nav');
  nav.innerHTML = navItems.map(([v, l]) => `<button data-view="${v}">${icon(v)}<span>${l}</span></button>`).join('');
  nav.addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    state.view = b.dataset.view;
    setActiveNav();
    render();
  });

  const pr = document.getElementById('projectRoot');
  pr.value = state.projectRoot;
  pr.addEventListener('change', () => {
    state.projectRoot = pr.value.trim();
    localStorage.setItem('sr_projectRoot', state.projectRoot);
    render();
  });

  document.getElementById('panel').addEventListener('click', onAction);
  setActiveNav();
  render();
}

init();

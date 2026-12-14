// 渲染层的共用部分（desktop-ui-v2 design D2、D5）：状态、IPC 调用、错误条、确认对话框。
export const state = {
  view: 'workbench',
  scope: { kind: 'global' }, // { kind: 'global' } 或 { kind: 'project', path }
};

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function currentRoot() {
  return state.scope.kind === 'project' ? state.scope.path : undefined;
}

// 错误条：任何失败都显示原因，不静默（验收 3）。
export function showError(text) {
  const bar = document.getElementById('errorbar');
  if (!bar) return;
  bar.hidden = false;
  bar.innerHTML = `<span class="msg">${esc(text)}</span><button type="button" class="btn ghost" data-dismiss-error>关闭</button>`;
}

export function clearError() {
  const bar = document.getElementById('errorbar');
  if (bar) {
    bar.hidden = true;
    bar.innerHTML = '';
  }
}

export function showNotice(text) {
  const bar = document.getElementById('noticebar');
  if (!bar) return;
  bar.hidden = !text;
  bar.innerHTML = text ? `<span class="msg">${esc(text)}</span>` : '';
}

// 调用 IPC。IPC 抛异常（含窗口外的失败）或返回 ok:false 时在错误条显示原因，并返回 { ok:false, error }，调用方可继续处理。
export async function call(method, params = {}) {
  clearError(); // 新的调用开始时清掉上一次的错误；失败后的刷新不会再清（错误留到下一次调用或切页）
  const merged = { ...params };
  const root = currentRoot();
  if (root && merged.projectRoot === undefined) merged.projectRoot = root;
  let r;
  try {
    r = await window.api.call(method, merged);
  } catch (e) {
    r = { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  if (!r || typeof r.ok !== 'boolean') r = { ok: false, error: `${method} 返回了无法识别的结果` };
  if (!r.ok) showError(r.error || `${method} 失败`);
  return r;
}

// 确认对话框：返回 Promise<boolean>。内容由调用方给出（已转义的 HTML）。
let dialogOpen = false; // 同一时间只开一个确认框；重入（如双击）直接当作取消，不动已打开的框
export function confirmDialog({ title, bodyHtml, okLabel = '确认', cancelLabel = '取消' }) {
  const dlg = document.getElementById('confirm');
  if (dialogOpen) return Promise.resolve(false);
  dialogOpen = true;
  return new Promise((resolve) => {
    dlg.innerHTML = `<form method="dialog"><h3>${esc(title)}</h3><div class="dlg-body">${bodyHtml || ''}</div><div class="dlg-actions"><button type="button" value="cancel" class="btn ghost">${esc(cancelLabel)}</button><button value="ok" class="btn">${esc(okLabel)}</button></div></form>`;
    // 不只依赖 close 事件：按钮点击当场给出结果，close（含 Esc）作兜底；只结算一次
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      dialogOpen = false;
      if (dlg.open) dlg.close();
      resolve(ok);
    };
    dlg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => finish(b.value === 'ok')));
    dlg.addEventListener('close', () => finish(dlg.returnValue === 'ok'), { once: true });
    dlg.returnValue = 'cancel';
    dlg.showModal();
  });
}

export function listHtml(items) {
  return items && items.length ? `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
}

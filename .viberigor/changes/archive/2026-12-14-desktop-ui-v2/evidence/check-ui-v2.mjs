// desktop-ui-v2 主题、对比度与溢出检查（任务 6.2）：沙箱里启动真实 Electron，
// 浅色与深色下对六页量取对比度（WCAG 2.x 相对亮度），在 880×600 的窗口下检查横向溢出，并为每页每主题截图。
// 用法（仓库根目录，先 npm run build）：node .viberigor/changes/desktop-ui-v2/evidence/check-ui-v2.mjs [--out <目录>]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launch, makeSandbox, runCli, sleep, nav } from './harness.mjs';

const argv = process.argv.slice(2);
const outDir = resolve(argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : join(import.meta.dirname, 'shots-v2'));
mkdirSync(outDir, { recursive: true });

// 页内量取：每类样本取页面上全部匹配元素里的最低对比度；背景沿祖先链取第一个不透明背景
const MEASURE = `(() => {
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const parse = (s) => { const m = s.match(/[\\d.]+/g).map(Number); return { rgb: m.slice(0, 3), a: m.length > 3 ? m[3] : 1 }; };
  const mix = (f, b) => f.rgb.map((v, i) => v * f.a + b[i] * (1 - f.a));
  const bgOf = (el) => {
    const stack = [];
    for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.a > 0) stack.push(c); if (c.a === 1) break; }
    let base = [255, 255, 255];
    if (!stack.length || stack[stack.length - 1].a < 1) base = parse(getComputedStyle(document.body).backgroundColor).rgb;
    for (let i = stack.length - 1; i >= 0; i--) base = mix(stack[i], base);
    return base;
  };
  const samples = {
    '页标题': 'h2.panel-h', '次要文字 .sub': '.sub', '次要文字 .muted': '.muted', '卡片标签 .k': '.card .k', '卡片小标题 h4': '.card h4', '表头 th': 'th',
    '表格正文 td': 'td', '字段标签 .field': '.field', '主按钮': '.btn:not(.ghost):not(.danger):not(:disabled)', '次按钮': '.btn.ghost:not(:disabled)',
    '标签 .tag': '.tag', '导航项': '#nav button:not(.active)', '导航选中项': '#nav button.active', '输入框': 'input:not([type=checkbox]):not([type=file])',
    '下拉框': 'select', '文本域': 'textarea', '链接式按钮 .link': 'button.link', '提示条 .banner': '.banner', '范围条': '#scopebar', '错误条': '#errorbar:not([hidden])',
    '提示卡 notice': '.card[id$=notice]', '行内代码 code': 'code', '对话框': 'dialog[open]', '健康项（警告）': 'tr.lvl-warn td:first-child', '健康项（错误）': 'tr.lvl-error td:first-child',
  };
  const out = [];
  for (const [name, sel] of Object.entries(samples)) {
    const els = [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null || e.matches('dialog[open]'));
    if (!els.length) { out.push({ name, missing: true }); continue; }
    let min = Infinity;
    for (const el of els) {
      if (!el.innerText || !el.innerText.trim()) { if (!('value' in el)) continue; }
      const fg = parse(getComputedStyle(el).color);
      const bg = bgOf(el);
      const f = mix(fg, bg);
      const L1 = lum(f), L2 = lum(bg);
      min = Math.min(min, (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05));
    }
    out.push(min === Infinity ? { name, missing: true } : { name, ratio: +min.toFixed(2), count: els.length });
  }
  return out;
})()`;

// 溢出：文档横向滚动，或面板内元素的右边缘超出视口
const OVERFLOW = `(() => {
  const vw = document.documentElement.clientWidth;
  const bad = [];
  if (document.documentElement.scrollWidth > vw + 1) bad.push('document ' + document.documentElement.scrollWidth + '>' + vw);
  for (const el of document.querySelectorAll('#content *, #sidebar *')) {
    if (el.offsetParent === null) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.right > vw + 1) bad.push((el.id || el.className || el.tagName) + ' right=' + Math.round(r.right));
  }
  return bad.slice(0, 8);
})()`;

const box = makeSandbox('ui2-chk-');
for (const args of [['init', '--apply'], ['config', 'set', 'link', 'copy'], ['scene', 'add', 'work'], ['add', 'demo-alpha', '--scene', 'work'], ['add', 'demo-beta', '--scene', 'general'], ['sync']]) {
  const r = runCli(box, args);
  if (r.code !== 0) throw new Error(`准备失败 ${args.join(' ')}：${r.err}`);
}
// 造出健康页的警告与可修复项，与一份视图备份
import { rmSync, symlinkSync } from 'node:fs';
rmSync(join(box.sandbox, '.claude', 'skills', 'demo-beta'), { recursive: true, force: true });
symlinkSync(join(box.sandbox, 'gone'), join(box.sandbox, '.claude', 'skills', 'demo-beta'), 'junction');

const app = await launch(box, 9631);
const result = { contrast: {}, overflow: {} };
const click = (sel) => `(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'MISSING:'+${JSON.stringify(sel)};e.click();return ''})()`;
const waitFor = async (expr, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await app.ev(expr)) return true; await sleep(250); } return false; };
try {
  for (let i = 0; i < 60 && !(await app.ev("!!document.querySelector('#panel h2')")); i++) await sleep(500);
  await app.send('Emulation.setDeviceMetricsOverride', { width: 880, height: 600, deviceScaleFactor: 1, mobile: false });
  await app.ev(`window.api.call('mcp.add',{def:{name:'srv',type:'stdio',command:'echo',args:['a']}}).then(()=>1)`);
  await app.ev(`window.api.call('scene.addMcp',{name:'work',mcp:'srv'}).then(()=>1)`);
  await app.ev(`window.api.call('projects.add',{path:${JSON.stringify(box.proj)}}).then(()=>1)`);
  await app.ev('location.reload()');
  await sleep(1500);
  await waitFor("!!document.querySelector('#panel h2')");

  const pageSetup = {
    workbench: async () => {},
    scenes: async () => { await app.ev(click('[data-action="open"][data-name="work"]')); await sleep(900); },
    library: async () => { await app.ev(click('[data-action="why"][data-name="demo-alpha"]')); await sleep(900); await app.ev(click('[data-action="check-update"]')); await sleep(900); },
    mcp: async () => { await app.ev(click('[data-action="edit"][data-name="srv"]')); await sleep(900); },
    agents: async () => {},
    health: async () => {},
  };
  const views = Object.keys(pageSetup);
  for (const theme of ['light', 'dark']) {
    await app.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
    for (const view of views) {
      await app.ev(nav(view));
      await waitFor(`document.querySelector('#nav button.active')?.dataset.view===${JSON.stringify(view)}`);
      await sleep(1200);
      await pageSetup[view]();
      if (view === 'scenes') { await app.ev("window.api.call('scene.list',{})"); }
      const key = `${theme}/${view}`;
      // 沙箱里到不了的状态（迁移提示、提示卡、标签、行内代码、警告行）用同样的类名放一份样本，只为量取样式的对比度；量完即删
      await app.ev(`(()=>{const d=document.createElement('div');d.id='synthetic';d.innerHTML='<div class="banner warn"><div>迁移提示样本</div></div><div class="card" id="x-notice"><p>提示卡样本 <code>code</code> <span class="tag">标签</span></p></div><table class="tbl"><tbody><tr class="lvl-warn"><td>警告</td><td>样本</td></tr><tr class="lvl-error"><td>错误</td><td>样本</td></tr></tbody></table>';document.getElementById('panel').appendChild(d)})()`);
      result.contrast[key] = await app.ev(MEASURE);
      result.overflow[key] = await app.ev(OVERFLOW);
      await app.ev("document.getElementById('synthetic')?.remove()");
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const shot = await app.send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
          writeFileSync(join(outDir, `${theme}-${view}.jpg`), Buffer.from(shot.result.data, 'base64'));
          break;
        } catch (e) {
          console.log(`截图重试 ${key}：${e.message}`);
          await app.send('Page.bringToFront').catch(() => {});
        }
      }
    }
    // 对话框与错误条：打开确认对话框、触发一条错误
    await app.ev(nav('scenes'));
    await sleep(1200);
    await app.ev(click('[data-action="rename"][data-name="work"]'));
    await sleep(500);
    result.contrast[`${theme}/对话框`] = await app.ev(MEASURE);
    result.overflow[`${theme}/对话框`] = await app.ev(OVERFLOW);
    await app.ev("document.querySelector('#confirm button[value=cancel]').click()");
    await app.ev("import('./core.js').then(m=>m.showError('示例错误：检查错误条的对比度'))");
    await sleep(300);
    result.contrast[`${theme}/错误条`] = await app.ev(MEASURE);
    await app.ev("import('./core.js').then(m=>m.clearError())");
  }
} finally {
  await app.close();
}

writeFileSync(join(outDir, 'check.json'), JSON.stringify(result, null, 2));
const low = [];
const seen = new Set();
const all = new Set();
for (const [k, list] of Object.entries(result.contrast)) for (const it of list) { all.add(it.name); if (!it.missing) seen.add(it.name); if (it.ratio !== undefined && it.ratio < 4.5) low.push(`${k} ${it.name} ${it.ratio}`); }
const over = Object.entries(result.overflow).filter(([, v]) => v.length).map(([k, v]) => `${k}: ${v.join('；')}`);
const missing = [...all].filter((n) => !seen.has(n));
console.log('对比度低于 4.5:1 的项：', low.length ? '\n  ' + low.join('\n  ') : '无');
console.log('溢出（880×600）：', over.length ? '\n  ' + over.join('\n  ') : '无');
console.log('所有页面与主题组合里一次都没取到的样本：', missing.join('、') || '无');
process.exit(low.length || over.length ? 1 : 0);

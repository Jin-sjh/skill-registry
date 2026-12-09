// 界面状态与对比度检查（任务 6.2）：在临时用户目录里启动 Electron，
// (1) 浅色/深色下对六页的主要文字与控件量取对比度（WCAG 2.x 相对亮度公式），列出低于 4.5:1 的项；
// (2) Agent 区块的三种状态：正常、显式指定（--agent codex，禁用并说明）、getAgents 失败（降级为只显示当前 Agent），各截一张图。
// 用法（仓库根目录，先 npm run build）：node .viberigor/changes/desktop-ui-redesign/evidence/check-ui.mjs --out <输出目录>
// 同时覆盖 USERPROFILE、HOME、APPDATA、LOCALAPPDATA，不触碰真实用户目录。
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';

const repo = resolve(import.meta.dirname, '../../../../..');
const electronPath = createRequire(join(repo, 'package.json'))('electron');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const argv = process.argv.slice(2);
const outDir = resolve(argv[argv.indexOf('--out') + 1] || 'check-out');
mkdirSync(join(outDir, 'shots'), { recursive: true });

// 页内量取对比度：每类样本取页面上第一个匹配元素，背景沿祖先链取第一个不透明背景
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
    '正文': 'h2.panel-h', '次要文字 .muted/.sub': '.sub', '卡片标签 .card .k': '.card .k', '表头 th': 'th',
    '表格正文 td': 'td', '字段标签 .field': '.field', '提示 .tip': '.tip', '主按钮 .btn': '.btn:not(.ghost):not(.danger):not(:disabled)',
    '次按钮 .btn.ghost': '.btn.ghost', '危险按钮 .btn.danger': '.btn.danger', '标签 .tag': '.tag:not(.on)', '选中标签 .tag.on': '.tag.on',
    '导航项': '#nav button:not(.active)', '导航选中项': '#nav button.active', '输入框': 'input:not([type=checkbox])',
    '日志 .o': '.log .o', '日志 .w': '.log .w', '日志 .e': '.log .e', '日志正文 .log': '.log',
  };
  const out = [];
  for (const [name, sel] of Object.entries(samples)) {
    const el = document.querySelector(sel);
    if (!el) { out.push({ name, missing: true }); continue; }
    const target = el.matches('.log') && el.firstElementChild ? el : el;
    const fg = parse(getComputedStyle(target).color);
    const bg = bgOf(target);
    const f = mix(fg, bg);
    const L1 = lum(f), L2 = lum(bg);
    out.push({ name, ratio: +((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)).toFixed(2) });
  }
  return out;
})()`;

async function session(label, extraArgs, body) {
  const sandbox = mkdtempSync(join(tmpdir(), 'ui-chk-'));
  const userData = mkdtempSync(join(tmpdir(), 'ui-chk-ud-'));
  const proj = join(sandbox, 'proj');
  mkdirSync(join(proj, '.git'), { recursive: true });
  writeFileSync(join(proj, '.skills.toml'), '');
  mkdirSync(join(sandbox, '.claude'), { recursive: true });
  mkdirSync(join(sandbox, '.codex'), { recursive: true });
  for (const [n, v] of [['demo-alpha', '1.0.0'], ['demo-beta', '0.1.0']]) {
    const dir = join(sandbox, '.skills-registry', n, v);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${n}\nversion: ${v}\ndescription: fixture\n---\n\n# ${n}\n`);
  }
  const appData = join(sandbox, 'AppData', 'Roaming');
  const localAppData = join(sandbox, 'AppData', 'Local');
  mkdirSync(appData, { recursive: true });
  mkdirSync(localAppData, { recursive: true });
  const port = 9611;
  const env = { ...process.env, USERPROFILE: sandbox, HOME: sandbox, APPDATA: appData, LOCALAPPDATA: localAppData };
  delete env.SKILLS_AGENT;
  delete env.SKILLS_AGENT_BY_APP;
  const child = spawn(electronPath, ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userData}`, ...extraArgs], { cwd: repo, stdio: 'ignore', env });
  let ws;
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((ok) => { const i = ++id; pending.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval 失败');
    return r.result?.result?.value;
  };
  try {
    const end = Date.now() + 30000;
    while (!ws && Date.now() < end) {
      try {
        const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
        if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; }); }
      } catch { await sleep(400); }
    }
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    for (let i = 0; i < 60 && !(await ev("!!document.querySelector('#panel h2')")); i++) await sleep(500);
    await ev(`(()=>{const e=document.getElementById('projectRoot');e.value=${JSON.stringify(proj)};e.dispatchEvent(new Event('change'));})()`);
    await sleep(1500);
    return await body({ ev, send, proj });
  } finally {
    try {
      const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      const b = new WebSocket(v.webSocketDebuggerUrl);
      await new Promise((ok, bad) => { b.onopen = ok; b.onerror = bad; });
      b.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
      await sleep(500);
    } catch { /* 已退出 */ }
    await sleep(1500);
    if (child.exitCode === null) child.kill();
    await sleep(500);
    for (const d of [sandbox, userData]) { try { rmSync(d, { recursive: true, force: true }); } catch { /* 忽略 */ } }
  }
}

const result = { contrast: {}, agentStates: {} };
const shot = async (send, name) => {
  const s = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, 'shots', name), Buffer.from(s.result.data, 'base64'));
};

// (1) 对比度：先用 API 造出 harness 与 MCP，再逐页、逐主题量取
await session('contrast', [], async ({ ev, send, proj }) => {
  await ev(`window.api.call('mcpAdd', { name: 'm1', type: 'stdio', command: 'npx', args: ['-y'], projectRoot: ${JSON.stringify(proj)} })`);
  await ev(`window.api.call('harnessAdd', { name: 'h1', scene: 'general', projectRoot: ${JSON.stringify(proj)} })`);
  await ev(`window.api.call('harnessAddMcp', { name: 'h1', mcpName: 'm1', projectRoot: ${JSON.stringify(proj)} })`);
  for (const theme of ['light', 'dark']) {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
    for (const view of ['overview', 'init', 'skills', 'harness', 'mcp', 'doctor']) {
      await ev(`state.view = ${JSON.stringify(view)}; state.pendingLog = '<div class="log"><div class="o">ok</div><div class="w">warn</div><div class="e">err</div></div>'; setActiveNav(); render()`);
      await sleep(900);
      result.contrast[`${theme}/${view}`] = await ev(MEASURE);
    }
  }
});

// (2) Agent 区块三种状态
await session('normal', [], async ({ ev, send }) => {
  await ev("state.view = 'overview'; render()");
  await sleep(900);
  result.agentStates.normal = await ev("(()=>{const s=document.getElementById('ov_agent');const b=document.querySelector('[data-action=\"setAgent\"]');return {select:!!s,selectDisabled:s&&s.disabled,buttonDisabled:b&&b.disabled,tip:(document.querySelector('.tip.flat')||{}).innerText||''}})()");
  await shot(send, 'agent-normal.png');
});
await session('explicit', ['--agent', 'codex'], async ({ ev, send }) => {
  await ev("state.view = 'overview'; render()");
  await sleep(900);
  result.agentStates.explicit = await ev("(()=>{const s=document.getElementById('ov_agent');const b=document.querySelector('[data-action=\"setAgent\"]');return {select:!!s,selectDisabled:s&&s.disabled,buttonDisabled:b&&b.disabled,tip:(document.querySelector('.tip.flat')||{}).innerText||''}})()");
  await shot(send, 'agent-explicit.png');
});
await session('degraded', [], async ({ ev, send }) => {
  // 让 getAgents 失败（页内替换 call），验证区块降级为只显示当前 Agent
  await ev("(()=>{const orig=call; call=(m,p)=>m==='getAgents'?Promise.reject(new Error('x')):orig(m,p);})()");
  await ev("state.view = 'overview'; render()");
  await sleep(900);
  result.agentStates.degraded = await ev("(()=>({select:!!document.getElementById('ov_agent'),button:!!document.querySelector('[data-action=\"setAgent\"]'),cards:document.querySelectorAll('.cards .card').length,firstCard:document.querySelector('.cards .card').innerText.replace(/\\s+/g,' ')}))()");
  await shot(send, 'agent-degraded.png');
});

writeFileSync(join(outDir, 'check.json'), JSON.stringify(result, null, 2));
const low = [];
for (const [k, list] of Object.entries(result.contrast)) for (const it of list) if (it.ratio !== undefined && it.ratio < 4.5) low.push(`${k} ${it.name} ${it.ratio}`);
const seen = new Set();
const all = new Set();
for (const list of Object.values(result.contrast)) for (const it of list) { all.add(it.name); if (!it.missing) seen.add(it.name); }
const missing = [...all].filter((n) => !seen.has(n));
console.log('对比度低于 4.5:1 的项：', low.length ? '\n  ' + low.join('\n  ') : '无');
console.log('十二种页面与主题组合里一次都没取到的样本：', missing.join('、') || '无');
console.log('Agent 状态：', JSON.stringify(result.agentStates));

// 桌面端界面走查：在临时用户目录里真实启动 Electron，用 CDP 驱动六个页面的全部操作，
// 每步之后记录页面反馈文本与沙箱目录的文件快照；可选地在浅色/深色与两种窗口尺寸下截图并检查横向溢出。
// 用法（仓库根目录，先 npm run build）：
//   node .viberigor/changes/desktop-ui-redesign/evidence/walkthrough-ui.mjs --out <输出目录> [--shots]
// 同时覆盖 USERPROFILE、HOME、APPDATA、LOCALAPPDATA，--user-data-dir 指向沙箱之外的临时目录，不触碰真实用户目录。
// 结束时用 CDP 的 Browser.close 正常关闭自己启动的进程，并删除临时目录。
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { createRequire } from 'node:module';

const repo = resolve(import.meta.dirname, '../../../../..');
const electronPath = createRequire(join(repo, 'package.json'))('electron');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const argv = process.argv.slice(2);
const outDir = resolve(argv[argv.indexOf('--out') + 1] || 'walkthrough-out');
const wantShots = argv.includes('--shots');
mkdirSync(outDir, { recursive: true });

// ---------- 沙箱 ----------
const sandbox = mkdtempSync(join(tmpdir(), 'ui-walk-'));
const userData = mkdtempSync(join(tmpdir(), 'ui-walk-ud-'));
const proj = join(sandbox, 'proj');
mkdirSync(join(proj, '.git'), { recursive: true });
writeFileSync(join(proj, '.skills.toml'), '');
mkdirSync(join(sandbox, '.claude'), { recursive: true });
mkdirSync(join(sandbox, '.codex'), { recursive: true });
for (const [n, v] of [['demo-alpha', '1.0.0'], ['demo-alpha', '1.2.0'], ['demo-beta', '0.1.0']]) {
  const dir = join(sandbox, '.skills-registry', n, v);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${n}\nversion: ${v}\ndescription: fixture ${n}\n---\n\n# ${n}\n`);
}
const appData = join(sandbox, 'AppData', 'Roaming');
const localAppData = join(sandbox, 'AppData', 'Local');
mkdirSync(appData, { recursive: true });
mkdirSync(localAppData, { recursive: true });

function norm(s) {
  return s
    .split(sandbox).join('<SB>')
    .split(sandbox.replace(/\\/g, '\\\\')).join('<SB>')
    .split(sandbox.replace(/\\/g, '/')).join('<SB>')
    .replace(/ui-walk-[A-Za-z0-9]{6}/g, '<SB>')
    .replace(/\d{4}-\d{2}-\d{2}T[\d:.-]+Z?/g, '<TS>')
    .replace(/\d{8,}/g, '<N>');
}
function snapshot() {
  const out = {};
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const rel = norm(relative(sandbox, p).replace(/\\/g, '/'));
      let st;
      try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) { out[rel + '/'] = ''; walk(p); }
      else out[rel] = createHash('sha1').update(norm(readFileSync(p, 'utf8'))).digest('hex').slice(0, 10);
    }
  };
  walk(sandbox);
  return out;
}

// ---------- 启动与 CDP ----------
const port = 9511;
const cleanEnv = { ...process.env };
delete cleanEnv.SKILLS_AGENT;
delete cleanEnv.SKILLS_AGENT_BY_APP;
const child = spawn(electronPath, ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userData}`], {
  cwd: repo,
  stdio: 'ignore',
  env: { ...cleanEnv, USERPROFILE: sandbox, HOME: sandbox, APPDATA: appData, LOCALAPPDATA: localAppData },
});

async function connect() {
  const end = Date.now() + 30000;
  while (Date.now() < end) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = targets.find((t) => t.type === 'page');
      if (page) {
        const sock = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((ok, bad) => { sock.onopen = ok; sock.onerror = bad; });
        return sock;
      }
    } catch { /* 还没起来 */ }
    await sleep(400);
  }
  throw new Error('连不上渲染进程');
}

let ws;
let msgId = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((ok) => { const i = ++msgId; pending.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
function onMessage(m) {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
}
async function ev(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval 失败');
  return r.result?.result?.value;
}
// 页面稳定：#panel 内容连续两次读取一致
async function settle() {
  let prev = null;
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    const cur = await ev("document.getElementById('panel').innerHTML.length + ':' + document.querySelectorAll('#panel [disabled]').length");
    if (cur === prev && i >= 2) return;
    prev = cur;
  }
}

// 页内操作片段：设置控件值、勾选、点击（用选择器，不依赖布局）
const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const setv = (sel, v) => `(()=>{const e=${q(sel)};if(!e)return ${JSON.stringify('MISSING:' + sel)};e.value=${JSON.stringify(v)};return ''})()`;
const check = (sel, on) => `(()=>{const e=${q(sel)};if(!e)return ${JSON.stringify('MISSING:' + sel)};e.checked=${on};return ''})()`;
const click = (sel) => `(()=>{const e=${q(sel)};if(!e)return ${JSON.stringify('MISSING:' + sel)};e.click();return ''})()`;
const nav = (view) => click(`#nav [data-view="${view}"]`);

const steps = [];
async function step(label, ...actions) {
  const missing = [];
  await ev('window.__dialogs = []');
  for (const a of actions) {
    const r = await ev(a);
    if (r) missing.push(r);
    await sleep(120);
  }
  await settle();
  const dialogs = await ev('window.__dialogs');
  const fb = await ev("(()=>{const l=document.querySelector('#panel .log');return l?l.innerText.replace(/\\s+/g,' ').trim().slice(0,600):''})()");
  const heading = await ev("(document.querySelector('#panel h2')||{}).innerText||''");
  steps.push({ label, heading, feedback: norm(fb), dialogs, missing, files: snapshot() });
  console.log(`${missing.length ? '!' : '.'} ${label}${missing.length ? '  ' + missing.join(',') : ''}`);
}

try {
  ws = await connect();
  ws.onmessage = onMessage;
  await send('Page.enable');
  await send('Runtime.enable');
  for (let i = 0; i < 60 && !(await ev("!!document.querySelector('#panel h2')")); i++) await sleep(500);

  // 确认框在页内替换为“记录并取消”，避免依赖 CDP 对话框事件的时序
  await ev('window.__dialogs = []; window.confirm = (m) => { window.__dialogs.push(m); return false; }');
  await step('设置项目目录', `(()=>{const e=document.getElementById('projectRoot');e.value=${JSON.stringify(proj)};e.dispatchEvent(new Event('change'));return ''})()`);
  // 概览
  await step('概览：切换场景', nav('overview'), click('[data-action="setScene"]'));
  await step('概览：设置模式 strict', setv('#ov_mode', 'strict'), click('[data-action="setMode"]'));
  await step('概览：设置链接 copy', setv('#ov_link', 'copy'), click('[data-action="setLink"]'));
  await step('概览：共享注册表 开', check('#ov_share', true), click('[data-action="setShare"]'));
  await step('概览：Agent 切换（确认框取消）', click('[data-action="setAgent"]'));
  // 初始化
  await step('初始化：预览', nav('init'), click('[data-action="init"]'));
  await step('初始化：应用', check('#init_apply', true), click('[data-action="init"]'));
  // 技能
  await step('技能：添加订阅 demo-alpha@1.0.0', nav('skills'), setv('#sk_name', 'demo-alpha@1.0.0'), click('[data-action="addSkill"]'));
  await step('技能：添加项目级订阅 demo-beta@0.1.0', setv('#sk_name', 'demo-beta@0.1.0'), check('#sk_proj', true), click('[data-action="addSkill"]'));
  await step('技能：同步 dry-run', check('#sy_dry', true), click('[data-action="sync"]'));
  await step('技能：同步', click('[data-action="sync"]'));
  await step('技能：为何安装 demo-alpha', setv('#why_name', 'demo-alpha'), click('[data-action="why"]'));
  await step('技能：运行诊断', click('[data-action="doctor"]'));
  await step('技能：移除项目级订阅 demo-beta@0.1.0', nav('skills'), setv('#rm_name', 'demo-beta@0.1.0'), check('#rm_proj', true), click('[data-action="removeSkill"]'));
  // MCP
  await step('MCP：新增 stdio m1', nav('mcp'), setv('#m_name', 'm1'), setv('#m_type', 'stdio'), setv('#m_cmd', 'npx'), setv('#m_args', '-y,@x/y'), setv('#m_env', 'A=1'), setv('#m_desc', 'fixture'), click('[data-action="mcpAdd"]'));
  await step('MCP：新增 remote m2', setv('#m_name', 'm2'), setv('#m_type', 'remote'), setv('#m_cmd', ''), setv('#m_args', ''), setv('#m_env', ''), setv('#m_url', 'https://example.test/mcp'), setv('#m_headers', 'K=V'), click('[data-action="mcpAdd"]'));
  // Harness
  await step('Harness：创建 h1', nav('harness'), setv('#hn_name', 'h1'), click('[data-action="harnessCreate"]'));
  await step('Harness：创建 h2', setv('#hn_name', 'h2'), click('[data-action="harnessCreate"]'));
  await step('Harness：h1 设场景', click('[data-action="harnessSetScene"][data-name="h1"]'));
  await step('Harness：h1 设模型', setv('#hmodel_h1', 'sonnet'), click('[data-action="harnessSetModel"][data-name="h1"]'));
  await step('Harness：h1 加 MCP m1', setv('#hmcp_h1', 'm1'), click('[data-action="harnessAddMcp"][data-name="h1"]'));
  await step('Harness：h1 移除 MCP m1', click('[data-action="harnessRmMcp"][data-name="h1"][data-mcp="m1"]'));
  await step('Harness：h1 再加 MCP m2', setv('#hmcp_h1', 'm2'), click('[data-action="harnessAddMcp"][data-name="h1"]'));
  await step('Harness：h1 切换 dry-run', check('#hdry_h1', true), click('[data-action="harnessUse"][data-name="h1"]'));
  await step('Harness：h1 切换', click('[data-action="harnessUse"][data-name="h1"]'));
  await step('Harness：h1 回滚', click('[data-action="harnessRestore"][data-name="h1"]'));
  await step('Harness：删除 h2', click('[data-action="harnessRemove"][data-name="h2"]'));
  await step('MCP：删除 m2', nav('mcp'), click('[data-action="mcpRemove"][data-name="m2"]'));
  await step('诊断', nav('doctor'));

  // 截图与溢出检查
  const shots = [];
  if (wantShots) {
    mkdirSync(join(outDir, 'shots'), { recursive: true });
    const views = ['overview', 'init', 'skills', 'harness', 'mcp', 'doctor'];
    for (const theme of ['light', 'dark']) {
      for (const [w, h] of [[1120, 780], [880, 600]]) {
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
        await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
        for (const v of views) {
          await ev(nav(v));
          await settle();
          const m = await ev("({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth,pw:document.getElementById('panel').scrollWidth,pc:document.getElementById('panel').clientWidth})");
          const shot = await send('Page.captureScreenshot', { format: 'png' });
          const file = `${theme}-${w}x${h}-${v}.png`;
          writeFileSync(join(outDir, 'shots', file), Buffer.from(shot.result.data, 'base64'));
          shots.push({ file, overflow: m.sw > m.cw || m.pw > m.pc, metrics: m });
        }
      }
    }
    await send('Emulation.setEmulatedMedia', { features: [] });
    await send('Emulation.clearDeviceMetricsOverride');
    console.log(`截图 ${shots.length} 张，溢出 ${shots.filter((s) => s.overflow).length} 张`);
  }
  writeFileSync(join(outDir, 'steps.json'), JSON.stringify({ steps, shots }, null, 2));
  console.log(`完成：${steps.length} 步，缺失控件 ${steps.filter((s) => s.missing.length).length} 步 -> ${join(outDir, 'steps.json')}`);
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

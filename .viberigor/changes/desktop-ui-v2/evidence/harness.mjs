// 桌面端走查的公共部分：沙箱、启动 Electron、CDP。同时覆盖 USERPROFILE、HOME、APPDATA、LOCALAPPDATA，
// --user-data-dir 指向沙箱外的临时目录；用 CDP 的 Browser.close 正常关闭自己启动的进程，不按进程名结束。
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

export const repo = resolve(import.meta.dirname, '../../../..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function makeSandbox(prefix = 'ui2-walk-') {
  const sandbox = mkdtempSync(join(tmpdir(), prefix));
  const userData = mkdtempSync(join(tmpdir(), `${prefix}ud-`));
  const appData = join(sandbox, 'AppData', 'Roaming');
  const localAppData = join(sandbox, 'AppData', 'Local');
  mkdirSync(appData, { recursive: true });
  mkdirSync(localAppData, { recursive: true });
  mkdirSync(join(sandbox, '.claude'), { recursive: true });
  mkdirSync(join(sandbox, '.codex'), { recursive: true });
  for (const [n, v] of [['demo-alpha', '1.0.0'], ['demo-alpha', '1.2.0'], ['demo-beta', '0.1.0']]) {
    const dir = join(sandbox, '.skills-registry', n, v);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${n}\nversion: ${v}\ndescription: fixture ${n}\n---\n\n# ${n}\n`);
  }
  const proj = join(sandbox, 'proj');
  mkdirSync(join(proj, '.git'), { recursive: true });
  return { sandbox, userData, appData, localAppData, proj };
}

export function snapshot(sandbox) {
  const out = {};
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const rel = relative(sandbox, p).replace(/\\/g, '/');
      let st;
      try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) { out[rel + '/'] = ''; walk(p); }
      else out[rel] = createHash('sha1').update(readFileSync(p)).digest('hex').slice(0, 10);
    }
  };
  walk(sandbox);
  return out;
}

export async function launch(box, port) {
  const electronPath = createRequire(join(repo, 'package.json'))('electron');
  const env = { ...process.env, USERPROFILE: box.sandbox, HOME: box.sandbox, APPDATA: box.appData, LOCALAPPDATA: box.localAppData };
  for (const k of ['SKILLS_AGENT', 'SKILLS_AGENT_BY_APP', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR']) delete env[k];
  const child = spawn(electronPath, ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${box.userData}`], { cwd: repo, stdio: 'ignore', env });
  let ws;
  const end = Date.now() + 40000;
  while (Date.now() < end && !ws) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = targets.find((t) => t.type === 'page');
      if (page) {
        const s = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((ok, bad) => { s.onopen = ok; s.onerror = bad; });
        ws = s;
      }
    } catch { /* 还没起来 */ }
    if (!ws) await sleep(400);
  }
  if (!ws) throw new Error('连不上渲染进程');
  let id = 0;
  const pending = new Map();
  const consoleErrors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
    else if (d.method === 'Runtime.exceptionThrown') consoleErrors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') consoleErrors.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
    else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') consoleErrors.push(d.params.entry.text);
  };
  // 每条 CDP 命令最多等 30 秒：超时就报错，不让走查脚本无限挂起（截图在窗口被遮挡时偶尔收不到回应）
  const send = (method, params = {}) => new Promise((ok, bad) => {
    const i = ++id;
    const timer = setTimeout(() => { pending.delete(i); bad(new Error(`CDP 超时：${method}`)); }, 30000);
    pending.set(i, (d) => { clearTimeout(timer); ok(d); });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval 失败');
    return r.result?.result?.value;
  };
  const settle = async () => {
    let prev = null;
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      const cur = await ev("document.getElementById('panel').innerHTML.length + ':' + document.getElementById('errorbar').innerHTML.length");
      if (cur === prev && i >= 2) return;
      prev = cur;
    }
  };
  const close = async () => {
    try { ws.send(JSON.stringify({ id: ++id, method: 'Browser.close' })); } catch { /* 已关闭 */ }
    await sleep(1500);
    try { child.kill(); } catch { /* 已退出 */ }
    for (const d of [box.sandbox, box.userData]) { try { rmSync(d, { recursive: true, force: true }); } catch { /* 忽略 */ } }
  };
  return { ev, send, settle, close, consoleErrors };
}

// 页内操作片段
const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
export const click = (sel) => `(()=>{const e=${q(sel)};if(!e)return ${JSON.stringify('MISSING:' + sel)};e.click();return ''})()`;
export const setv = (sel, v) => `(()=>{const e=${q(sel)};if(!e)return ${JSON.stringify('MISSING:' + sel)};e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('change',{bubbles:true}));return ''})()`;
export const nav = (view) => click(`#nav [data-view="${view}"]`);

// 用构建产物的命令行在沙箱里准备状态（只写沙箱主目录）。legacy=true 时写旧结构（内部测试开关）。
import { spawnSync } from 'node:child_process';
export function runCli(box, args, { agent = 'claude-code', legacy = false, cwd } = {}) {
  const env = { ...process.env, USERPROFILE: box.sandbox, HOME: box.sandbox, APPDATA: box.appData, LOCALAPPDATA: box.localAppData, SKILLS_AGENT: agent };
  for (const k of ['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR']) delete env[k];
  if (legacy) env.SKILLS_LEGACY_WRITES = '1';
  const r = spawnSync(process.execPath, [join(repo, 'dist', 'index.js'), ...args], { cwd: cwd ?? box.proj, env, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

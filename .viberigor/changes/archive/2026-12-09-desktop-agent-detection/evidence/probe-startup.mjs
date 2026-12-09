// 沙箱探针：在临时用户目录中真实启动桌面应用，检查「启动时确定 Agent」的各种情形。
// 用法（仓库根目录，先 npm run build）：node .viberigor/changes/desktop-agent-detection/evidence/probe-startup.mjs
// 通过 --remote-debugging-port 连上渲染进程，调用 window.api.call('getAgents')；
// 用 --user-data-dir 固定应用的 userData，从而可预先写入 agent-choice.json。
// 同时覆盖 USERPROFILE、HOME、APPDATA、LOCALAPPDATA，不触碰真实用户目录。
// 窗口会短暂出现；结束时用 CDP 的 Browser.close 正常关闭自己启动的进程，不按进程名杀进程。
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';

const repo = resolve(import.meta.dirname, '../../../../..');
const electronPath = createRequire(join(repo, 'package.json'))('electron');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cdp(port, fn) {
  const res = await fetch(`http://127.0.0.1:${port}/json`);
  const targets = await res.json();
  const page = targets.find((t) => t.type === 'page');
  if (!page) throw new Error('没有页面目标');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
  const send = (method, params) => new Promise((ok) => { const i = ++id; pending.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
  try { return await fn(send); } finally { ws.close(); }
}

async function callApi(port, method, params = {}) {
  return cdp(port, async (send) => {
    const r = await send('Runtime.evaluate', {
      expression: `window.api && window.api.call(${JSON.stringify(method)}, ${JSON.stringify(params)})`,
      awaitPromise: true,
      returnByValue: true,
    });
    return r.result?.result?.value;
  });
}

async function evalPage(port, expression) {
  return cdp(port, async (send) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    return r.result?.result?.value;
  });
}

// 等概览页渲染出 Agent 区块（或确认已渲染完成但没有该区块），返回页面快照
async function overviewSnapshot(port) {
  const end = Date.now() + 30000;
  while (Date.now() < end) {
    try {
      const snap = await evalPage(port, `(() => {
        const cards = document.querySelector('#panel .cards');
        if (!cards) return null;
        const sel = document.getElementById('ov_agent');
        const btn = document.querySelector('[data-action="setAgent"]');
        return {
          cards: cards.querySelectorAll('.card').length,
          agentCard: cards.querySelector('.card').innerText.replace(/\s+/g, ' '),
          hasSelect: !!sel,
          selectDisabled: sel ? sel.disabled : null,
          buttonDisabled: btn ? btn.disabled : null,
          options: sel ? [...sel.options].map((o) => o.text) : [],
          selected: sel ? sel.value : null,
          tip: document.querySelector('#panel .tip') ? document.querySelector('#panel .tip').innerText : '',
        };
      })()`);
      if (snap) return snap;
    } catch { /* 页面还没好 */ }
    await sleep(500);
  }
  throw new Error('概览页没有渲染出来');
}

async function waitApi(port, method, pred, timeoutMs = 30000) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    try {
      last = await callApi(port, method);
      if (last && pred(last)) return last;
    } catch { /* 端口还没起来 */ }
    await sleep(500);
  }
  throw new Error(`等待超时，最后结果: ${JSON.stringify(last)}`);
}

async function closeBrowser(port) {
  try {
    const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const ws = new WebSocket(v.webSocketDebuggerUrl);
    await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
    ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    await sleep(300);
  } catch { /* 已经退出 */ }
}

async function portClosed(port, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try { await fetch(`http://127.0.0.1:${port}/json/version`); } catch { return true; }
    await sleep(300);
  }
  return false;
}

let nextPort = 9411;
const results = [];

async function scenario(label, { dirs = [], choice, env = {}, args = [], body }) {
  const sandbox = mkdtempSync(join(tmpdir(), 'agent-probe-'));
  const appData = join(sandbox, 'AppData', 'Roaming');
  const localAppData = join(sandbox, 'AppData', 'Local');
  const userData = join(appData, 'probe-userdata');
  mkdirSync(localAppData, { recursive: true });
  mkdirSync(userData, { recursive: true });
  for (const d of dirs) mkdirSync(join(sandbox, d), { recursive: true });
  if (choice) writeFileSync(join(userData, 'agent-choice.json'), JSON.stringify({ agent: choice }));
  const port = nextPort++;
  const cleanEnv = { ...process.env };
  delete cleanEnv.SKILLS_AGENT;
  delete cleanEnv.SKILLS_AGENT_BY_APP;
  const child = spawn(electronPath, ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userData}`, ...args], {
    cwd: repo,
    stdio: 'ignore',
    env: { ...cleanEnv, USERPROFILE: sandbox, HOME: sandbox, APPDATA: appData, LOCALAPPDATA: localAppData, ...env },
  });
  let ok = false;
  let detail = '';
  try {
    detail = await body(port, { sandbox, userData });
    ok = detail.startsWith('OK');
  } catch (e) {
    detail = `异常: ${e.message}`;
  } finally {
    await closeBrowser(port);
    if (!(await portClosed(port))) child.kill();
    await portClosed(port, 5000);
    await sleep(500);
    rmSync(sandbox, { recursive: true, force: true });
  }
  results.push({ label, ok, detail });
  console.log(`${ok ? '通过' : '失败'}  ${label}\n      ${detail}`);
}

const expectAgent = (name, source) => async (port) => {
  const r = await waitApi(port, 'getAgents', (x) => x.ok);
  const got = `current=${r.data.current} source=${r.data.source}`;
  const cur = r.data.agents.filter((a) => a.current).map((a) => a.name).join(',');
  return r.data.agents.filter((a) => a.current).length === 1 && r.data.current === name && r.data.source === source
    ? `OK ${got} 列表当前项=${cur}`
    : `期望 current=${name} source=${source}，实际 ${got} 列表当前项=${cur}`;
};

await scenario('(a) 只有 .claude 目录，无选择文件：检测到 claude-code', {
  dirs: ['.claude'],
  body: expectAgent('claude-code', 'detected'),
});

await scenario('(a2) 什么目录都没有：回退 workbuddy', {
  body: expectAgent('workbuddy', 'default'),
});

await scenario('(b) 选择文件为 codex（即使只有 .claude）：沿用选择', {
  dirs: ['.claude'],
  choice: 'codex',
  body: expectAgent('codex', 'remembered'),
});

await scenario('(c) 环境变量 SKILLS_AGENT 与应用标记相同：不算显式，仍按选择文件', {
  dirs: ['.claude'],
  choice: 'codex',
  env: { SKILLS_AGENT: 'claude-code', SKILLS_AGENT_BY_APP: 'claude-code' },
  body: expectAgent('codex', 'remembered'),
});

await scenario('(c2) 用户自己设置的 SKILLS_AGENT（无标记）：显式', {
  choice: 'codex',
  env: { SKILLS_AGENT: 'gemini' },
  body: expectAgent('gemini', 'explicit'),
});

await scenario('(d) --agent 参数优先于选择文件', {
  choice: 'codex',
  args: ['--agent', 'trae'],
  body: expectAgent('trae', 'explicit'),
});

await scenario('(e) 在界面接口里切换：写选择文件、应用重启、新 Agent 生效且可再次切换', {
  dirs: ['.claude', '.codex'],
  body: async (port, { userData }) => {
    const first = await waitApi(port, 'getAgents', (x) => x.ok);
    if (first.data.current !== 'claude-code' || first.data.source !== 'detected') return `起点不符: ${JSON.stringify(first.data)}`;
    const r = await callApi(port, 'setAgent', { name: 'codex' });
    if (!r?.ok || !r.data?.restart) return `setAgent 返回异常: ${JSON.stringify(r)}`;
    // 重启后同一端口会换成新进程
    await sleep(1500);
    const second = await waitApi(port, 'getAgents', (x) => x.ok && x.data.current === 'codex', 40000);
    if (second.data.source !== 'remembered') return `重启后来源应为 remembered，实际 ${second.data.source}`;
    // 重启后的进程继承了应用写下的环境变量，仍应允许再切换（自锁防护）
    const again = await callApi(port, 'setAgent', { name: 'claude-code' });
    if (!again?.ok || !again.data?.restart) return `重启后再次切换被拒绝: ${JSON.stringify(again)}`;
    await sleep(1500);
    const third = await waitApi(port, 'getAgents', (x) => x.ok && x.data.current === 'claude-code', 40000);
    return third.data.source === 'remembered'
      ? `OK claude-code(detected) -> codex -> claude-code，均为重启后生效，选择文件在 ${userData}`
      : `第二次重启后来源异常: ${third.data.source}`;
  },
});

await scenario('(f) 概览页：检测到时显示来源与下拉框，可操作', {
  dirs: ['.claude'],
  body: async (port) => {
    const x = await overviewSnapshot(port);
    return x.cards === 7 && x.hasSelect && x.selectDisabled === false && x.buttonDisabled === false &&
      x.selected === 'claude-code' && x.agentCard.includes('已检测到（未固定）') &&
      x.options.includes('claude-code（已检测到）') && x.options.includes('gemini（未检测到目录）')
      ? 'OK ' + JSON.stringify({ agentCard: x.agentCard, options: x.options.slice(0, 3) })
      : '快照不符: ' + JSON.stringify(x);
  },
});

await scenario('(g) 概览页：--agent 显式指定时下拉框与按钮禁用并有说明', {
  args: ['--agent', 'codex'],
  body: async (port) => {
    const x = await overviewSnapshot(port);
    return x.hasSelect && x.selectDisabled === true && x.buttonDisabled === true &&
      x.agentCard.includes('由环境变量或参数指定') && x.tip.includes('命令行参数或环境变量')
      ? 'OK ' + JSON.stringify({ agentCard: x.agentCard, tip: x.tip })
      : '快照不符: ' + JSON.stringify(x);
  },
});

const failed = results.filter((r) => !r.ok);
console.log(`\n合计 ${results.length} 个情形，失败 ${failed.length}`);
process.exit(failed.length ? 1 : 0);

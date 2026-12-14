// desktop-ui-v2 沙箱走查：真实启动 Electron，用 CDP 逐页驱动。随检查点扩充；每步记录结果，任何一步失败则退出码非 0。
// 用法（仓库根目录，先 npm run build）：node .viberigor/changes/desktop-ui-v2/evidence/walkthrough-ui-v2.mjs
import { click, launch, makeSandbox, nav, runCli, setv, sleep, snapshot } from './harness.mjs';

const results = [];
const check = (label, ok, detail = '') => { results.push(ok); console.log(`${ok ? '.' : '!'} ${label}${ok ? '' : '  ' + detail}`); };
const same = (a, b) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok) for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[k] !== b[k]) console.log(`    差异：${k}`);
  return ok;
};

async function part(name, port, prepare, body) {
  console.log(`# ${name}`);
  const box = makeSandbox();
  prepare(box);
  const app = await launch(box, port);
  try {
    for (let i = 0; i < 60 && !(await app.ev("!!document.querySelector('#panel h2')")); i++) await sleep(500);
    await app.settle();
    await body(app, box);
    check(`${name}：窗口内无控制台错误`, app.consoleErrors.length === 0, app.consoleErrors.join(' | '));
  } catch (e) {
    results.push(false);
    console.log('! 走查中断：' + (e instanceof Error ? e.message : e));
  } finally {
    await app.close();
  }
}
const text = (app, sel) => app.ev(`(document.querySelector(${JSON.stringify(sel)})||{}).innerText||''`);
const waitFor = async (app, expr, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await app.ev(expr)) return true; await sleep(300); } return false; };
const dialogOpen = (app) => waitFor(app, "document.getElementById('confirm').open");
const act = async (app, ...actions) => { for (const a of actions) { const r = await app.ev(a); if (r) throw new Error(r); await sleep(150); } await app.settle(); };

// ---- C0：骨架 ----
await part('C0 骨架', 9522, () => {}, async (app, box) => {
  const before = snapshot(box.sandbox);
  check('六个导航，标题与导航文字一致', await app.ev(`(async()=>{
    const bs=[...document.querySelectorAll('#nav button')]; if(bs.length!==6) return false;
    for(const b of bs){b.click();await new Promise(r=>setTimeout(r,300)); if(document.querySelector('#panel h2').innerText.trim()!==b.innerText.trim()) return false;}
    return true;})()`));
  check('范围条默认全局，没有自由输入的项目目录', await app.ev("document.getElementById('scopeSelect').value==='' && !document.getElementById('projectRoot')"));
  check('window.api 提供 call 与 pickDirectory', await app.ev("typeof window.api.call==='function' && typeof window.api.pickDirectory==='function'"));
  check('旧方法被拒绝并说明原因', await app.ev(`(async()=>{const r=await window.api.call('harnessUse',{});return r.ok===false&&r.error.includes('未知方法')})()`));
  check('IPC 失败显示在错误条', await app.ev(`(async()=>{const m=await import('./core.js');const r=await m.call('no.such.method');return r.ok===false&&!document.getElementById('errorbar').hidden&&document.getElementById('errorbar').innerText.includes('未知方法')})()`));
  check('没有写任何沙箱文件', same(snapshot(box.sandbox), before));
});

// ---- C1：首次使用引导 ----
await part('C1 首次使用引导', 9523, () => {}, async (app, box) => {
  check('没有配置时工作台显示引导，没有场景切换器', (await text(app, '#panel')).includes('首次使用') && !(await app.ev("!!document.getElementById('switch-scene')")));
  const before = snapshot(box.sandbox);
  check('引导期间未写文件', same(before, snapshot(box.sandbox)));
  await act(app, click('[data-action="guide-init"]'));
  check('创建配置后进入“导入已有技能”步骤', (await text(app, '#panel')).includes('导入已有技能'));
  const cfgAfterInit = snapshot(box.sandbox);
  await act(app, click('[data-action="guide-import-preview"]'));
  check('预览导入不写文件', same(cfgAfterInit, snapshot(box.sandbox)));
  await act(app, click('[data-action="guide-done"]'));
  check('完成引导后进入工作台，每个 Agent 一行', (await app.ev("document.querySelectorAll('#agent-rows tbody tr').length")) >= 2);
});

// ---- C1：迁移提示 ----
await part('C1 迁移提示', 9524, (box) => {
  for (const args of [['init', '--apply'], ['add', 'demo-alpha', '--scene', 'work']]) {
    const r = runCli(box, args, { legacy: true });
    if (r.code !== 0) throw new Error('准备旧配置失败：' + r.err);
  }
}, async (app, box) => {
  check('有旧配置时顶部显示迁移提示', await app.ev("!!document.getElementById('migration-banner')"));
  const before = snapshot(box.sandbox);
  await act(app, click('[data-action="migrate-preview"]'));
  check('迁移预览对话框已打开，确认前文件不变', (await app.ev("document.getElementById('confirm').open")) === true && same(before, snapshot(box.sandbox)));
  await act(app, `document.querySelector('#confirm button[value="cancel"]').click() && ''`);
  check('取消后文件不变且提示仍在', same(before, snapshot(box.sandbox)) && (await app.ev("!!document.getElementById('migration-banner')")));
  await act(app, click('[data-action="migrate-preview"]'));
  await dialogOpen(app);
  await act(app, `document.querySelector('#confirm button[value="ok"]').click() && ''`);
  await waitFor(app, "!document.getElementById('migration-banner')");
  await app.settle();
  const gone = !(await app.ev("!!document.getElementById('migration-banner')"));
  const sw = await app.ev("!!document.getElementById('switch-scene')");
  const bak = Object.keys(snapshot(box.sandbox)).some((k) => k.includes('.pre-scene-model.'));
  check('确认后迁移完成：提示消失，出现场景切换器与备份文件', gone && sw && bak, `提示消失=${gone} 切换器=${sw} 备份=${bak} 错误条=${await text(app, '#errorbar')}`);
});

// ---- C1：场景切换的预览与确认 ----
await part('C1 场景切换', 9525, (box) => {
  for (const args of [['init', '--apply'], ['scene', 'add', 'work'], ['add', 'demo-alpha', '--scene', 'work']]) {
    const r = runCli(box, args);
    if (r.code !== 0) throw new Error(`准备失败 ${args.join(' ')}：${r.err}`);
  }
}, async (app, box) => {
  const before = snapshot(box.sandbox);
  await act(app, setv('#switch-scene', 'work'), click('[data-action="switch-preview"]'));
  const preview = await text(app, '#confirm');
  check('预览对话框列出逐 Agent 的改动', (await app.ev("document.getElementById('confirm').open")) === true && preview.includes('claude-code'));
  check('预览期间没有写文件', same(before, snapshot(box.sandbox)));
  await act(app, `document.querySelector('#confirm button[value="cancel"]').click() && ''`);
  check('取消后没有写文件，当前场景不变', same(before, snapshot(box.sandbox)) && (await text(app, '#cur-scene')) === 'general');
  await act(app, setv('#switch-scene', 'work'), click('[data-action="switch-preview"]'));
  await dialogOpen(app);
  await act(app, `document.querySelector('#confirm button[value="ok"]').click() && ''`);
  await waitFor(app, "!!document.getElementById('use-result')");
  await app.settle();
  const curScene = await text(app, '#cur-scene');
  const useRes = await text(app, '#use-result');
  check('确认后当前场景变为 work，页面显示逐 Agent 的结果', curScene === 'work' && useRes.includes('claude-code'), `场景=${curScene} 结果=${useRes.slice(0, 120)} 错误条=${await text(app, '#errorbar')}`);
  check('视图里出现预览中列出的技能', Object.keys(snapshot(box.sandbox)).some((k) => k.startsWith('.claude/skills/demo-alpha')), '未找到 demo-alpha');
});

// ---- C2：场景页 ----
const dlg = async (app, v) => { await dialogOpen(app); await act(app, `document.querySelector('#confirm button[value="${v}"]').click() && ''`); };
const sceneNames = (app) => app.ev("[...document.querySelectorAll('#scene-table tbody tr')].map(r=>r.dataset.scene)");
await part('C2 场景页', 9526, (box) => {
  for (const args of [['init', '--apply'], ['scene', 'add', 'work'], ['add', 'demo-alpha', '--scene', 'work']]) {
    const r = runCli(box, args);
    if (r.code !== 0) throw new Error(`准备失败 ${args.join(' ')}：${r.err}`);
  }
}, async (app, box) => {
  await act(app, nav('scenes'));
  await waitFor(app, "!!document.getElementById('scene-table')");
  check('列表显示 general 与 work，general 的删除按钮不可用', same(await sceneNames(app), ['general', 'work']) && (await app.ev("document.querySelector('tr[data-scene=general] [data-action=remove]').disabled")));
  // 创建：空场景
  await act(app, setv('#new-name', 'blank'), click('[data-action="create-empty"]'));
  await waitFor(app, "(document.getElementById('scene-notice')||{}).innerText?.includes('blank')");
  check('空场景创建成功并展开', (await sceneNames(app)).includes('blank') && (await text(app, '#scene-detail')).includes('blank'));
  // 重名：错误条
  await act(app, setv('#new-name', 'blank'), click('[data-action="create-empty"]'));
  check('重名被拒绝并显示原因', (await text(app, '#errorbar')).includes('已存在'));
  // 复制
  await act(app, click('[data-action="mode"][data-mode="copy"]'));
  await act(app, setv('#new-name', 'work2'), setv('#copy-from', 'work'), click('[data-action="create-copy"]'));
  await waitFor(app, "[...document.querySelectorAll('#scene-table tbody tr')].some(r=>r.dataset.scene==='work2')");
  await act(app, click('[data-action="open"][data-name="work2"]'));
  check('复制的场景带有原场景的技能', (await text(app, '#scene-detail')).includes('demo-alpha'));
  // 抓取
  await act(app, click('[data-action="mode"][data-mode="capture"]'));
  const before = snapshot(box.sandbox);
  await act(app, setv('#new-name', 'cur'), click('[data-action="capture-preview"]'));
  await dialogOpen(app);
  check('抓取预览对话框已打开，确认前文件不变', same(before, snapshot(box.sandbox)));
  await dlg(app, 'cancel');
  check('取消抓取后没有创建场景', !(await sceneNames(app)).includes('cur'));
  await act(app, setv('#new-name', 'cur'), click('[data-action="capture-preview"]'));
  await dlg(app, 'ok');
  await waitFor(app, "[...document.querySelectorAll('#scene-table tbody tr')].some(r=>r.dataset.scene==='cur')");
  check('确认抓取后场景出现', (await sceneNames(app)).includes('cur'), JSON.stringify(await app.ev("({open:document.getElementById('confirm').open,rv:document.getElementById('confirm').returnValue,dlg:document.getElementById('confirm').innerText.slice(0,60),log:(window.__log||[]).slice(-14),err:document.getElementById('errorbar').innerText,scenes:[...document.querySelectorAll('#scene-table tbody tr')].map(r=>r.dataset.scene)})")));
  // 按面编辑
  await act(app, click('[data-action="open"][data-name="work"]'));
  await act(app, setv('#add-skill', 'demo-beta'), click('[data-action="skill-add"]'));
  await waitFor(app, "document.getElementById('scene-detail')?.innerText.includes('demo-beta')");
  check('加入技能后详情显示', (await text(app, '#scene-detail')).includes('demo-beta'));
  await act(app, setv('#tier', 'pro'), click('[data-action="tier-set"]'));
  await waitFor(app, "document.getElementById('tier')?.value==='pro'");
  check('设置档位后详情显示 pro', (await app.ev("document.getElementById('tier').value")) === 'pro');
  await app.ev("window.api.call('mcp.add',{def:{name:'srv',type:'stdio',command:'echo',args:['--api-key=SECRET123']}}).then(()=>1)");
  await act(app, nav('scenes'));
  await act(app, click('[data-action="open"][data-name="work"]'));
  await act(app, setv('#add-mcp', 'srv'), click('[data-action="mcp-add"]'));
  await waitFor(app, "document.getElementById('scene-detail')?.innerText.includes('srv')");
  check('启用 MCP 后详情显示', (await text(app, '#scene-detail')).includes('srv'));
  // 导出：遮盖密钥
  await act(app, click('[data-action="export"][data-name="work"]'));
  await waitFor(app, "!!document.getElementById('export-box')");
  const exp = await app.ev("document.getElementById('export-text').value");
  check('导出内容不含密钥，并列出被遮盖的项', !exp.includes('SECRET123') && (await text(app, '#export-box')).includes('--api-key='));
  // 导入：预览 → 确认
  await act(app, click('[data-action="mode"][data-mode="import"]'));
  const before2 = snapshot(box.sandbox);
  await act(app, setv('#imp-text', exp), setv('#imp-as', 'imported'), click('[data-action="import-preview"]'));
  await waitFor(app, "!!document.getElementById('import-box')");
  check('导入预览列出 MCP 的处理方式（本机已有相同定义则复用），且未写文件', (await text(app, '#import-box')).includes('复用 srv') && same(before2, snapshot(box.sandbox)), (await text(app, '#import-box')) + (await text(app, '#errorbar')));
  await act(app, click('[data-action="import-apply"]'));
  await waitFor(app, "[...document.querySelectorAll('#scene-table tbody tr')].some(r=>r.dataset.scene==='imported')");
  check('确认后导入的场景出现', (await sceneNames(app)).includes('imported'));
  // 删除：取消后仍在，确认后消失
  await act(app, click('[data-action="remove"][data-name="blank"]'));
  await dlg(app, 'cancel');
  check('取消删除后场景仍在', (await sceneNames(app)).includes('blank'));
  await act(app, click('[data-action="remove"][data-name="blank"]'));
  await dlg(app, 'ok');
  await waitFor(app, "![...document.querySelectorAll('#scene-table tbody tr')].some(r=>r.dataset.scene==='blank')");
  check('确认删除后场景消失', !(await sceneNames(app)).includes('blank'), await text(app, '#errorbar'));
  // 固定到项目
  await app.ev(`window.api.call('projects.add',{path:${JSON.stringify(box.proj)}}).then(()=>1)`);
  await app.ev('location.reload()');
  await sleep(1500);
  await waitFor(app, "!!document.querySelector('#panel h2')");
  await app.settle();
  await act(app, `(()=>{const s=document.getElementById('scopeSelect');const o=[...s.options].find(o=>o.value);if(!o)return 'NO-PROJECT-OPTION';s.value=o.value;s.dispatchEvent(new Event('change',{bubbles:true}));return ''})()`);
  await act(app, nav('scenes'));
  await act(app, click('[data-action="open"][data-name="work"]'));
  const before3 = snapshot(box.sandbox);
  await act(app, click('[data-action="pin"]'));
  await dialogOpen(app);
  check('固定预览期间未写文件', same(before3, snapshot(box.sandbox)));
  await dlg(app, 'ok');
  await waitFor(app, "document.getElementById('scene-detail')?.innerText.includes('已固定为此场景')");
  check('固定后项目视图出现技能且详情显示已固定', Object.keys(snapshot(box.sandbox)).some((k) => k.startsWith('proj/.claude/skills/demo-alpha')) && (await text(app, '#scene-detail')).includes('已固定为此场景'));
  await act(app, click('[data-action="unpin"]'));
  await dlg(app, 'ok');
  await waitFor(app, "!document.getElementById('scene-detail')?.innerText.includes('已固定为此场景')");
  check('取消固定后详情恢复', !(await text(app, '#scene-detail')).includes('已固定为此场景'));
});

console.log(`共 ${results.length} 步，${results.filter(Boolean).length} 步通过`);
process.exit(results.every(Boolean) ? 0 : 1);

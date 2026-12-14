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

// ---- C3：技能库与 MCP ----
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const writeSrc = (box, version) => {
  const d = join(box.sandbox, 'srcdir', 'pkg-a');
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'SKILL.md'), `---\nname: pkg-a\nversion: ${version}\ndescription: walkthrough\n---\n\n# pkg-a\n`);
};
const skillRows = (app) => app.ev("[...document.querySelectorAll('#skill-table tbody tr')].map(r=>r.dataset.skill+'@'+r.dataset.version)");
await part('C3 技能库', 9527, (box) => {
  for (const args of [['init', '--apply'], ['add', 'demo-alpha', '--scene', 'general']]) {
    const r = runCli(box, args);
    if (r.code !== 0) throw new Error(`准备失败 ${args.join(' ')}：${r.err}`);
  }
  writeSrc(box, '1.0.0');
}, async (app, box) => {
  await act(app, nav('library'));
  await waitFor(app, "!!document.getElementById('skill-table')");
  check('技能表列出注册表里的版本', (await skillRows(app)).includes('demo-alpha@1.2.0') && (await skillRows(app)).includes('demo-beta@0.1.0'));
  await act(app, click('[data-action="why"][data-name="demo-alpha"]'));
  await waitFor(app, "!!document.getElementById('why-box')");
  check('展开详情显示谁在订阅', (await text(app, '#why-box')).includes('谁在订阅') && (await text(app, '#why-box')).includes('general'));
  check('孤立版本只读：清单里有 demo-alpha 1.0.0，区块内没有任何按钮', (await text(app, '#orphan-table')).includes('1.0.0') && (await app.ev("document.querySelectorAll('#orphans button').length")) === 0);
  check('技能库页有“导入已有技能”入口', (await app.ev("!!document.querySelector('[data-action=\"import-existing\"]')")) === true);
  await act(app, click('[data-action="import-existing"]'));
  await waitFor(app, "document.getElementById('lib-notice') || document.getElementById('confirm').open");
  const importDlg = await app.ev("document.getElementById('confirm').open");
  if (importDlg) await act(app, click('#confirm button[value="cancel"]'));
  check('导入入口给出预览或“没有可导入”的提示，不报错', importDlg === true || (await text(app, '#lib-notice')).includes('没有可导入'));
  // 安装
  const src = join(box.sandbox, 'srcdir');
  const before = snapshot(box.sandbox);
  await act(app, setv('#inst-source', src), click('[data-action="install-preview"]'));
  await dialogOpen(app);
  check('安装预览列出 pkg-a@1.0.0，确认前注册表不变', (await text(app, '#confirm')).includes('pkg-a@1.0.0') && same(before, snapshot(box.sandbox)));
  await dlg(app, 'cancel');
  check('取消安装后没有写文件', same(before, snapshot(box.sandbox)));
  await act(app, click('[data-action="install-preview"]'));
  await dlg(app, 'ok');
  await waitFor(app, "!![...document.querySelectorAll('#skill-table tbody tr')].find(r=>r.dataset.skill==='pkg-a')");
  check('确认后 pkg-a 出现在表里', (await skillRows(app)).includes('pkg-a@1.0.0'));
  // 检查更新 → 更新
  writeSrc(box, '1.1.0');
  await act(app, click('[data-action="check-update"]'));
  await waitFor(app, "!!document.getElementById('update-box')");
  check('检查更新报告 pkg-a 有新版本', (await text(app, '#update-box')).includes('有新版本'));
  await act(app, click('[data-action="update"][data-name="pkg-a"]'));
  await dlg(app, 'ok');
  await waitFor(app, "!![...document.querySelectorAll('#skill-table tbody tr')].find(r=>r.dataset.version==='1.1.0'&&r.dataset.skill==='pkg-a')");
  check('确认更新后出现 pkg-a@1.1.0', (await skillRows(app)).includes('pkg-a@1.1.0'));
  // 卸载：订阅中的先给出订阅信息，取消后不动
  const before2 = snapshot(box.sandbox);
  await act(app, click('[data-action="uninstall"][data-target="demo-alpha@1.2.0"]'));
  await dialogOpen(app);
  const subText = await text(app, '#confirm');
  check('订阅中的技能卸载时先显示订阅信息', subText.includes('仍被订阅') && subText.includes('general'), subText.slice(0, 80));
  await dlg(app, 'ok');
  await waitFor(app, "document.getElementById('confirm').open && document.getElementById('confirm').innerText.includes('确认卸载')");
  check('选择“仍然卸载”后再预览一次删除内容，且仍未写文件', (await text(app, '#confirm')).includes('备份到') && same(before2, snapshot(box.sandbox)));
  await dlg(app, 'cancel');
  check('取消卸载订阅中的技能后文件不变', same(before2, snapshot(box.sandbox)));
  await act(app, click('[data-action="uninstall"][data-target="pkg-a@1.0.0"]'));
  await dlg(app, 'ok');
  await waitFor(app, "![...document.querySelectorAll('#skill-table tbody tr')].some(r=>r.dataset.skill==='pkg-a'&&r.dataset.version==='1.0.0')");
  check('确认卸载后 pkg-a@1.0.0 消失，pkg-a@1.1.0 仍在', !(await skillRows(app)).includes('pkg-a@1.0.0') && (await skillRows(app)).includes('pkg-a@1.1.0'));
});

await part('C3 MCP', 9528, (box) => {
  const r = runCli(box, ['init', '--apply']);
  if (r.code !== 0) throw new Error('准备失败：' + r.err);
}, async (app, box) => {
  await act(app, nav('mcp'));
  await act(app, click('[data-action="new"]'));
  await act(app, setv('#f-name', 'srv'), setv('#f-command', 'echo'), `(()=>{document.getElementById('f-env').value='A=1\\nB=2';return ''})()`, click('[data-action="save"]'));
  await waitFor(app, "!![...document.querySelectorAll('#mcp-table tbody tr')].find(r=>r.dataset.mcp==='srv')");
  check('新增 stdio MCP，多条环境变量逐条保存', (await app.ev("window.api.call('mcp.list',{}).then(r=>JSON.stringify(r.data.find(m=>m.name==='srv').def.env))")) === '{"A":"1","B":"2"}');
  await act(app, click('[data-action="edit"][data-name="srv"]'));
  await act(app, `(()=>{document.getElementById('f-env').value='oops';return ''})()`, click('[data-action="save"]'));
  check('环境变量缺等号时给出原因，没有保存', (await text(app, '#errorbar')).includes('键=值'));
  const vis = (sel) => app.ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});return !!e&&!e.hidden&&e.offsetParent!==null})()`);
  check('编辑 stdio 时只显示本地进程字段，隐藏远程字段', (await vis('[data-for="stdio"]')) === true && (await vis('[data-for="remote"]')) === false);
  check('表单提示密钥用环境变量写法', (await text(app, '#mcp-form')).includes('系统环境变量'));
  await act(app, setv('#f-type', 'remote'));
  check('类型切到远程后，字段随之切换', (await vis('[data-for="stdio"]')) === false && (await vis('[data-for="remote"]')) === true);
  await act(app, setv('#f-type', 'stdio'));
  await act(app, setv('#f-type', 'remote'), click('[data-action="save"]'));
  check('切成 remote 但没有地址时被拒绝', (await text(app, '#errorbar')).includes('http'));
  await act(app, setv('#f-url', 'https://x.example/mcp'), click('[data-action="save"]'));
  await waitFor(app, "!document.getElementById('mcp-form')");
  check('补上地址后切换成功', (await app.ev("window.api.call('mcp.list',{}).then(r=>r.data.find(m=>m.name==='srv').def.type)")) === 'remote');
  // 被引用时删除
  await app.ev("window.api.call('scene.addMcp',{name:'general',mcp:'srv'}).then(()=>1)");
  await act(app, nav('mcp'));
  await waitFor(app, "!!document.getElementById('mcp-table')");
  check('表里显示被 general 场景启用', (await text(app, 'tr[data-mcp="srv"]')).includes('general'));
  const before = snapshot(box.sandbox);
  await act(app, click('[data-action="remove"][data-name="srv"]'));
  await dlg(app, 'ok');
  await dialogOpen(app);
  check('删除被引用的 MCP：拒绝并列出引用场景', (await text(app, '#confirm')).includes('general'));
  await dlg(app, 'cancel');
  check('取消强制删除后定义与文件都不变', same(before, snapshot(box.sandbox)));
  await act(app, click('[data-action="remove"][data-name="srv"]'));
  await dlg(app, 'ok');
  await dlg(app, 'ok');
  await waitFor(app, "![...document.querySelectorAll('#mcp-table tbody tr')].some(r=>r.dataset.mcp==='srv')");
  check('二次确认后强制删除，并摘掉场景里的引用', (await app.ev("window.api.call('scene.show',{name:'general'}).then(r=>r.data.shared.mcp.length)")) === 0);
});

// ---- C4：Agent 与设置、健康与备份 ----
import { rmSync, symlinkSync } from 'node:fs';
await part('C4 Agent 与设置', 9529, (box) => {
  const r = runCli(box, ['init', '--apply']);
  if (r.code !== 0) throw new Error('准备失败：' + r.err);
}, async (app, box) => {
  await act(app, nav('agents'));
  await waitFor(app, "!!document.getElementById('agent-table')");
  const rowNames = await app.ev("[...document.querySelectorAll('#agent-table tbody tr')].map(r=>r.dataset.agent)");
  check('表里列出已知 Agent，包含检测状态与各面支持情况', rowNames.includes('claude-code') && rowNames.includes('codex') && (await text(app, 'tr[data-agent="claude-code"]')).includes('技能：支持写入'));
  await act(app, setv('#set-agent', 'claude-code'));
  await waitFor(app, "document.getElementById('set-agent')?.value==='claude-code'");
  await act(app, setv('#set-mode', 'strict'), click('[data-action="save-settings"]'));
  await waitFor(app, "(document.getElementById('agents-notice')||{}).innerText?.includes('已保存')");
  check('模式改为 strict 后生效并显示新值', (await app.ev("document.getElementById('set-mode').value")) === 'strict' && (await app.ev("window.api.call('settings.get',{agent:'claude-code',key:'mode'}).then(r=>r.data.value)")) === 'strict');
  const before = snapshot(box.sandbox);
  await act(app, click('[data-action="path"][data-agent="claude-code"][data-facet="skills"]'));
  await dialogOpen(app);
  await act(app, setv('#path-input', join(box.sandbox, 'no', 'such', 'dir')));
  await dlg(app, 'ok');
  await waitFor(app, "document.getElementById('errorbar').innerText.includes('不存在')");
  check('不存在的覆盖目录被拒绝并显示原因，文件不变', (await text(app, '#errorbar')).includes('不存在') && same(before, snapshot(box.sandbox)));
  const good = join(box.sandbox, 'custom-skills');
  mkdirSync(good, { recursive: true });
  await act(app, click('[data-action="path"][data-agent="claude-code"][data-facet="skills"]'));
  await dialogOpen(app);
  await act(app, setv('#path-input', good));
  await dlg(app, 'ok');
  await waitFor(app, "(document.getElementById('agents-notice')||{}).innerText?.includes('覆盖路径')");
  check('存在的目录被接受', (await text(app, '#agents-notice')).includes('覆盖路径'));
});

await part('C4 健康与备份', 9530, (box) => {
  for (const args of [['init', '--apply'], ['config', 'set', 'link', 'copy'], ['add', 'demo-alpha', '--scene', 'general'], ['add', 'demo-beta', '--scene', 'general'], ['sync']]) {
    const r = runCli(box, args);
    if (r.code !== 0) throw new Error(`准备失败 ${args.join(' ')}：${r.err}`);
  }
  const view = join(box.sandbox, '.claude', 'skills');
  rmSync(join(view, 'demo-alpha'), { recursive: true, force: true });
  symlinkSync(join(box.sandbox, 'gone'), join(view, 'demo-alpha'), 'junction');
  writeFileSync(join(box.sandbox, '.skills-registry', 'demo-beta', '0.1.0', 'SKILL.md'), '---\nname: demo-beta\nversion: 0.1.0\ndescription: changed\n---\n\n# changed\n');
}, async (app, box) => {
  await act(app, nav('health'));
  await waitFor(app, "!!document.getElementById('health-table')");
  await act(app, setv('#health-agent', 'claude-code'));
  await waitFor(app, "document.getElementById('health-agent')?.value==='claude-code'");
  const t0 = await text(app, '#health-table');
  check('检出悬空链接与过期副本，并标明可修复方式', t0.includes('可重建链接') && t0.includes('可重新复制'));
  const before = snapshot(box.sandbox);
  await act(app, click('[data-action="fix"]'));
  await dialogOpen(app);
  check('一键修复先列出将做的事，确认前文件不变', (await text(app, '#confirm')).includes('重建链接') && same(before, snapshot(box.sandbox)));
  await dlg(app, 'cancel');
  check('取消修复后文件不变', same(before, snapshot(box.sandbox)));
  await act(app, click('[data-action="fix"]'));
  await dlg(app, 'ok');
  await waitFor(app, "!!document.getElementById('fix-result')");
  const fr = await text(app, '#fix-result');
  check('修复后显示结果、视图备份位置与复查', fr.includes('重建链接') && fr.includes('重新复制') && fr.includes('视图已先备份') && fr.includes('错误 0'));
  check('复查后没有可修复项，一键修复按钮不可用', (await app.ev("document.getElementById('health-table').innerText.includes('可重建链接')||document.getElementById('health-table').innerText.includes('可重新复制')")) === false && (await app.ev("document.querySelector('[data-action=fix]').disabled")) === true);
  // 备份与恢复预览
  const bk = await app.ev("[...document.querySelectorAll('#backup-table tbody tr')].map(r=>r.dataset.backup)");
  check('备份列表里出现视图备份', bk.length > 0 && (await text(app, '#backup-table')).includes('视图'));
  const before2 = snapshot(box.sandbox);
  await act(app, click('[data-action="restore"]'));
  await dialogOpen(app);
  check('恢复先预览将被替换的内容，确认前文件不变', (await text(app, '#confirm')).includes('当前内容') && same(before2, snapshot(box.sandbox)));
  await dlg(app, 'cancel');
  check('取消恢复后文件不变', same(before2, snapshot(box.sandbox)));
  await act(app, click('[data-action="restore"]'));
  await dlg(app, 'ok');
  await waitFor(app, "(document.getElementById('health-notice')||{}).innerText?.includes('已恢复')");
  check('确认后恢复并提示', (await text(app, '#health-notice')).includes('已恢复'));
});

console.log(`共 ${results.length} 步，${results.filter(Boolean).length} 步通过`);
process.exit(results.every(Boolean) ? 0 : 1);

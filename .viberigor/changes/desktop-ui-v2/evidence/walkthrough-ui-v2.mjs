// desktop-ui-v2 沙箱走查：真实启动 Electron，用 CDP 逐页驱动。随检查点扩充；每步记录结果，失败时退出码非 0。
// 用法（仓库根目录，先 npm run build）：node .viberigor/changes/desktop-ui-v2/evidence/walkthrough-ui-v2.mjs [--part c0]
import { launch, makeSandbox, nav, sleep, snapshot, click } from './harness.mjs';

const box = makeSandbox();
const app = await launch(box, 9522);
const results = [];
const check = (label, ok, detail = '') => { results.push(ok); console.log(`${ok ? '.' : '!'} ${label}${ok ? '' : '  ' + detail}`); };

try {
  for (let i = 0; i < 60 && !(await app.ev("!!document.querySelector('#panel h2')")); i++) await sleep(500);
  const before = snapshot(box.sandbox);

  check('C0 导航恰有六项且标题与导航文字一致', await app.ev(`(async()=>{
    const labels=[...document.querySelectorAll('#nav button')].map(b=>b.innerText.trim());
    if(labels.length!==6) return false;
    for(const b of document.querySelectorAll('#nav button')){b.click();await new Promise(r=>setTimeout(r,300));
      if(document.querySelector('#panel h2').innerText.trim()!==b.innerText.trim()) return false;}
    return true;})()`));
  check('C0 范围条存在，默认全局，无自由输入的项目目录', await app.ev("document.getElementById('scopeSelect').value==='' && !document.getElementById('projectRoot')"));
  check('C0 window.api 提供 call 与 pickDirectory', await app.ev("typeof window.api.call==='function' && typeof window.api.pickDirectory==='function'"));
  check('C0 旧方法被拒绝并显示原因', await app.ev(`(async()=>{const r=await window.api.call('harnessUse',{});return r.ok===false&&r.error.includes('未知方法')})()`));
  check('C0 IPC 失败显示在错误条而不是停在上一页', await app.ev(`(async()=>{
    const m=await import('./core.js'); const r=await m.call('no.such.method'); return r.ok===false && !document.getElementById('errorbar').hidden && document.getElementById('errorbar').innerText.includes('未知方法')})()`));
  check('C0 走查期间没有写任何沙箱文件', JSON.stringify(snapshot(box.sandbox)) === JSON.stringify(before), '沙箱有变化');
  check('C0 窗口内无控制台错误', app.consoleErrors.length === 0, app.consoleErrors.join(' | '));
} catch (e) {
  results.push(false);
  console.log('! 走查中断：' + (e instanceof Error ? e.message : e));
} finally {
  await app.close();
}
console.log(`共 ${results.length} 步，${results.filter(Boolean).length} 步通过`);
process.exit(results.every(Boolean) ? 0 : 1);

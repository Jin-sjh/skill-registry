// 比对两次走查的 steps.json：逐步比较标题、反馈文本、确认框记录与沙箱文件快照，只打印有差异的步骤（每步最多 5 条）。
// 用法：node compare-walkthrough.mjs <基准目录> <对比目录>；有差异时退出码为 1。
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [a, b] = process.argv.slice(2).map((d) => JSON.parse(readFileSync(join(resolve(d), 'steps.json'), 'utf8')).steps);
let bad = 0;
if (a.length !== b.length) { console.log(`步数不同：${a.length} vs ${b.length}`); bad++; }
for (let i = 0; i < Math.min(a.length, b.length); i++) {
  const x = a[i];
  const y = b[i];
  const msgs = [];
  if (x.label !== y.label) msgs.push(`标签 ${x.label} | ${y.label}`);
  if (x.feedback !== y.feedback) msgs.push(`反馈 "${x.feedback.slice(0, 80)}" | "${y.feedback.slice(0, 80)}"`);
  if (JSON.stringify(x.dialogs) !== JSON.stringify(y.dialogs)) msgs.push('确认框记录不同');
  if (JSON.stringify(x.missing) !== JSON.stringify(y.missing)) msgs.push(`缺失控件 ${x.missing} | ${y.missing}`);
  for (const k of new Set([...Object.keys(x.files), ...Object.keys(y.files)])) {
    if (x.files[k] !== y.files[k]) msgs.push(`文件 ${k}`);
  }
  if (msgs.length) { bad++; console.log(`差异：${x.label}`); msgs.slice(0, 5).forEach((m) => console.log('  ' + m)); }
}
console.log(bad ? `共 ${bad} 处差异` : `全部 ${a.length} 步一致`);
process.exit(bad ? 1 : 0);

// 桌面端 IPC 层走查脚本：在临时 HOME 中按固定顺序调用 dispatch，记录每步返回值与最终文件快照。
// 用法：node walkthrough.mjs <distRoot> <outFile>
// 同一脚本分别对重构前（ecac092 构建）与重构后（当前构建）运行，比对两份输出。
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const [distRoot, outFile] = process.argv.slice(2);
const sandbox = mkdtempSync(join(tmpdir(), 'walkthrough-'));
const proj = join(sandbox, 'proj');
mkdirSync(join(proj, '.git'), { recursive: true });
process.env.USERPROFILE = sandbox;
process.env.HOME = sandbox;
delete process.env.SKILLS_AGENT;

function writeSkill(name, version) {
  const dir = join(sandbox, '.skills-registry', name, version);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\nversion: ${version}\ndescription: fixture ${name}\n---\n\n# ${name}\n`);
}
writeSkill('demo-alpha', '1.0.0');
writeSkill('demo-beta', '0.1.0');
// 项目订阅需要 .skills.toml
writeFileSync(join(proj, '.skills.toml'), '');
// 已有手写的 Claude 用户级 MCP 配置，使 harness 投影产生备份
writeFileSync(join(sandbox, '.claude.json'), JSON.stringify({ mcpServers: { handwritten: { command: 'node', args: ['x.js'] } } }, null, 2));

const api = await import(pathToFileURL(join(distRoot, 'electron', 'api.js')).href);
const dispatch = api.dispatch;

const normalize = (text) =>
  text.split(sandbox).join('<SANDBOX>').split(proj).join('<PROJ>').replace(/\.bak\.\d+/g, '.bak.<TS>');

const steps = [];
function step(label, method, params = {}) {
  const res = dispatch(method, params);
  steps.push({ label, method, params: JSON.parse(normalize(JSON.stringify(params))), result: JSON.parse(normalize(JSON.stringify(res))) });
}

const P = { projectRoot: proj };
step('01 状态', 'getState', P);
step('02 新建场景 work', 'addScene', { name: 'work' });
step('03 切换场景 work', 'setScene', { scene: 'work' });
step('04 全局添加 demo-alpha', 'addSkill', { name: 'demo-alpha', project: false, scene: 'work', ...P });
step('05 全局添加 demo-beta', 'addSkill', { name: 'demo-beta', project: false, scene: 'work', ...P });
step('06 sync dry-run', 'sync', { dryRun: true, ...P });
step('07 sync', 'sync', { ...P });
step('08 全局移除 demo-beta', 'removeSkill', { name: 'demo-beta', project: false, scene: 'work', ...P });
step('09 项目添加 demo-beta', 'addSkill', { name: 'demo-beta', project: true, scene: 'work', ...P });
step('10 项目移除 demo-beta', 'removeSkill', { name: 'demo-beta', project: true, scene: 'work', ...P });
step('11 项目移除不存在的订阅', 'removeSkill', { name: 'no-such', project: true, scene: 'work', ...P });
step('12 why demo-alpha', 'why', { name: 'demo-alpha', ...P });
step('13 列出技能', 'listSkills', P);
step('14 新建 harness h1', 'harnessAdd', { name: 'h1', scene: 'work' });
step('15 注册 MCP demo-search', 'mcpAdd', { name: 'demo-search', type: 'stdio', command: 'npx', args: ['-y', 'mcp-search'] });
step('16 重复注册 demo-search', 'mcpAdd', { name: 'demo-search', type: 'stdio', command: 'npx' });
step('17 harness h1 加入 demo-search', 'harnessAddMcp', { name: 'h1', mcpName: 'demo-search' });
step('18 harness h1 设置模型', 'harnessSetModel', { name: 'h1', model: 'demo-model' });
step('19 harness use h1 dry-run', 'harnessUse', { name: 'h1', dryRun: true, ...P });
step('20 harness use h1', 'harnessUse', { name: 'h1', dryRun: false, ...P });
step('21 harness restore h1', 'harnessRestore', { name: 'h1' });
step('22 harness restore 无记录', 'harnessRestore', { name: 'no-such' });
step('23 切换场景 general', 'setScene', { scene: 'general' });
step('24 harness 缺场景 use', 'harnessSetScene', { name: 'h1', scene: 'missing-scene' });
step('25 harness use h1（缺场景）', 'harnessUse', { name: 'h1', dryRun: false, ...P });
step('26 移除 MCP demo-search', 'mcpRemove', { name: 'demo-search' });
step('27 移除不存在的 MCP', 'mcpRemove', { name: 'no-such' });
step('28 harnessList', 'harnessList', P);
step('29 mcpList', 'mcpList', P);

// 最终文件快照（内容哈希，路径与时间戳已归一化）
const files = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === '.git') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else {
      const rel = relative(sandbox, full).split('\\').join('/').replace(/\.bak\.\d+/g, '.bak.<TS>');
      const content = readFileSync(full);
      const hash = createHash('sha256').update(content.toString('utf8').replace(/walkthrough-[A-Za-z0-9]{6}/g, 'walkthrough-<R>').replace(/\.bak\.[0-9][0-9A-Za-z-]*/g, '.bak.<TS>').replace(/\\\\/g, '/')).digest('hex').slice(0, 16);
      files.push(`${rel} ${content.length > 0 ? hash : 'empty'}`);
    }
  }
}
walk(sandbox);
files.sort();

// 最后统一归一化：临时目录的随机后缀与备份时间戳（输出中路径的反斜杠已转义，故对整段文本做替换）
const finalText = JSON.stringify({ steps, files }, null, 2)
  .replace(/walkthrough-[A-Za-z0-9]{6}/g, 'walkthrough-<R>')
  .replace(/\.bak\.<TS>-[0-9A-Za-z-]+/g, '.bak.<TS>')
  .replace(/\.bak\.[0-9][0-9A-Za-z-]*/g, '.bak.<TS>');
writeFileSync(outFile, finalText + '\n');
rmSync(sandbox, { recursive: true, force: true });
console.log('wrote', outFile, 'steps', steps.length, 'files', files.length);

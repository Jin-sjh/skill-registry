// registry-foundation 任务 8.1：沙箱走查。
// 用构建产物（dist/）在子进程里依次运行新命令；子进程的 USERPROFILE、HOME、APPDATA、LOCALAPPDATA 指向临时目录，
// CODEX_HOME、CLAUDE_CONFIG_DIR、CODEBUDDY_CONFIG_DIR、SKILLS_AGENT 被清除。
// 每步之后检查真实用户目录下本工具可能写入的位置（各 Agent 的视图、注册表、配置目录）的存在性、修改时间与条目未变。
// GitHub 来源由 127.0.0.1 上的本地服务提供（子进程里调用 run() 并传入 githubApi）。
// 用法：npm run build 之后，node .viberigor/changes/archive/2026-12-12-registry-foundation/evidence/walkthrough.mjs（归档前在 changes/registry-foundation/ 下）
import { spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { zipSync, strToU8 } from 'fflate';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const BIN = join(ROOT, 'dist', 'index.js');
const ENTRY = pathToFileURL(join(ROOT, 'dist', 'cli', 'entry.js')).href;
const SDK = pathToFileURL(join(ROOT, 'dist', 'sdk', 'index.js')).href;
const AGENT = 'claude-code';

const { buildContext, knownAgents } = await import(SDK);

// ---------- 真实用户目录的监视清单 ----------
const realHome = homedir();
const expand = (p) => (p.startsWith('~') ? join(realHome, p.slice(1)) : p);
const watched = new Set([join(realHome, '.config', 'skills'), join(realHome, '.skills-registry')]);
const informational = new Set(); // 投影文件：走查不运行 harness，任何命令都不写它们；正在运行的 Claude Code 等程序会写，只记录不断言
for (const agent of knownAgents({ home: realHome })) {
  const c = buildContext({ agent, home: realHome, env: {} });
  for (const p of [c.paths.viewDir, c.paths.registryDir, c.paths.sharedRegistryDir, c.paths.configDir]) watched.add(p);
  if (c.adapter.mcp?.user) informational.add(expand(c.adapter.mcp.user));
  if (c.adapter.model?.kind === 'file' && c.adapter.model.user) informational.add(expand(c.adapter.model.user));
}
function stamp(p) {
  if (!existsSync(p)) return 'absent';
  const st = lstatSync(p);
  if (st.isDirectory()) return `dir mtime=${st.mtimeMs} entries=${readdirSync(p).sort().join('|')}`;
  return `file mtime=${st.mtimeMs} size=${st.size}`;
}
const snap = (set) => new Map([...set].map((p) => [p, stamp(p)]));
// 自检：监视方式能发现“新增条目”与“目录被创建”
{
  const probe = mkdtempSync(join(tmpdir(), 'rf-probe-'));
  const s0 = stamp(probe);
  writeFileSync(join(probe, 'x'), '');
  const gone = join(probe, 'later');
  const s1 = stamp(gone);
  mkdirSync(gone);
  const ok = s0 !== stamp(probe) && s1 !== stamp(gone);
  rmSync(probe, { recursive: true, force: true });
  if (!ok) throw new Error('监视自检失败：stamp() 发现不了变化');
}
const realBefore = snap(watched);
const infoBefore = snap(informational);
function assertRealUntouched(step) {
  for (const [p, s] of realBefore) {
    const now = stamp(p);
    if (now !== s) fail(`${step}：真实目录发生变化 ${p}\n  之前 ${s}\n  之后 ${now}`);
  }
}

// ---------- 沙箱 ----------
const base = mkdtempSync(join(tmpdir(), 'rf-walkthrough-'));
const home = join(base, 'home');
const project = join(base, 'project');
mkdirSync(home, { recursive: true });
mkdirSync(project, { recursive: true });
const env = { ...process.env, USERPROFILE: home, HOME: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local') };
for (const k of ['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR', 'SKILLS_AGENT']) delete env[k];
const sandbox = buildContext({ agent: AGENT, home, env: {} });
const registry = sandbox.paths.sharedRegistryDir;
const view = sandbox.paths.viewDir;

const results = [];
let failed = false;
function fail(msg) {
  failed = true;
  console.log(`  ✗ ${msg}`);
}
function check(cond, msg) {
  if (cond) console.log(`  ✓ ${msg}`);
  else fail(msg);
  return cond;
}

function cli(args) {
  const r = spawnSync(process.execPath, [BIN, '--agent', AGENT, '--json', ...args], { cwd: project, env, encoding: 'utf8' });
  return parse(args, r);
}
function parse(args, r) {
  let body;
  try {
    body = JSON.parse(r.stdout);
  } catch {
    body = { ok: false, error: { code: 'UNPARSED', message: r.stdout + r.stderr } };
  }
  return { code: r.status, body, data: body.data };
}
function cliGithub(args, api) {
  // dist/index.js 不接受 githubApi；在同样的沙箱环境里起一个子进程直接调用 run()。
  const code = `import { run } from ${JSON.stringify(ENTRY)};
const c = await run(${JSON.stringify(['--agent', AGENT, '--json', ...args])}, { githubApi: ${JSON.stringify(api)} });
process.exitCode = c;`;
  return new Promise((done) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: project, env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('exit', (status) => done(parse(args, { status, stdout, stderr })));
  });
}
async function step(title, fn) {
  console.log(`\n[${results.length + 1}] ${title}`);
  const before = failed;
  failed = false;
  try {
    await fn();
  } catch (e) {
    fail(`异常：${e?.stack ?? e}`);
  }
  assertRealUntouched(title);
  if (!failed) console.log('  ✓ 真实用户目录未变');
  results.push({ title, ok: !failed });
  failed = failed || before;
}
const skill = (name, version, body = '') => `---\nname: ${name}\nversion: ${version}\n---\n# ${name}\n${body}`;
const hashTree = (root) => {
  const h = createHash('sha256');
  const walk = (abs, rel) => {
    for (const n of readdirSync(abs).sort()) {
      const a = join(abs, n);
      const st = lstatSync(a);
      if (st.isDirectory()) walk(a, `${rel}${n}/`);
      else h.update(`${rel}${n}\0`).update(st.isSymbolicLink() ? 'link' : readFileSync(a));
    }
  };
  if (existsSync(root)) walk(root, '');
  return h.digest('hex');
};
const fileHash = (p) => (existsSync(p) ? createHash('sha256').update(readFileSync(p)).digest('hex') : 'absent');

// ---------- 夹具 ----------
const localSrc = join(base, 'src-local');
mkdirSync(localSrc);
writeFileSync(join(localSrc, 'SKILL.md'), skill('local-a', '1.0.0'));
const zipFile = join(base, 'zip-b.zip');
writeFileSync(zipFile, zipSync({ 'zip-b/SKILL.md': strToU8(skill('zip-b', '1.0.0')) }));
const ghZip = zipSync({ 'owner-repo-abc123/SKILL.md': strToU8(skill('gh-c', '2.0.0')) });
const requests = [];
const server = createServer((req, res) => {
  requests.push(req.url);
  if (req.url === '/repos/owner/repo/zipball') res.writeHead(200, { 'content-type': 'application/zip' }).end(Buffer.from(ghZip));
  else res.writeHead(404).end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const api = `http://127.0.0.1:${server.address().port}`;
// 已有视图里的技能，供 import
mkdirSync(join(view, 'legacy-v'), { recursive: true });
writeFileSync(join(view, 'legacy-v', 'SKILL.md'), skill('legacy-v', '0.1.0'));

console.log(`沙箱：${base}`);
console.log(`真实目录监视 ${watched.size} 处（各 Agent 的视图、注册表、配置目录），投影文件 ${informational.size} 个只记录`);

try {
  await step('init', () => {
    const r = cli(['init']);
    check(r.code === 0 && r.body.ok, 'ok:true，退出码 0');
    check(existsSync(sandbox.paths.configFile), `全局配置创建在沙箱内：${sandbox.paths.configFile.slice(base.length)}`);
    check(!existsSync(join(registry, 'legacy-v')), 'init 不吸入技能');
  });

  await step('import（预览）与 import --apply', () => {
    const viewBefore = hashTree(view);
    const p = cli(['import']);
    check(p.code === 0 && p.body.ok, '预览 ok:true');
    check(!existsSync(join(registry, 'legacy-v')) && hashTree(view) === viewBefore, '预览零写入');
    const a = cli(['import', '--apply']);
    check(a.code === 0 && a.data?.status === 'ok', 'import --apply 状态 ok');
    check(existsSync(join(registry, 'legacy-v', '0.1.0', 'SKILL.md')), 'legacy-v@0.1.0 进入注册表');
    check(hashTree(view) === viewBefore, '原视图未改');
  });

  await step('install <本地目录>（预览与 --apply）', () => {
    const p = cli(['install', localSrc]);
    check(p.data?.status === 'preview' && !existsSync(join(registry, 'local-a')), `预览不写入（状态 ${p.data?.status}）`);
    const a = cli(['install', localSrc, '--apply']);
    check(a.data?.status === 'ok' && existsSync(join(registry, 'local-a', '1.0.0', 'SKILL.md')), 'local-a@1.0.0 安装');
    check(readFileSync(join(registry, '.skills-sources.toml'), 'utf8').includes('local-a'), '来源索引记录 local-a');
  });

  await step('install <ZIP>', () => {
    const a = cli(['install', zipFile, '--apply']);
    check(a.data?.status === 'ok' && existsSync(join(registry, 'zip-b', '1.0.0', 'SKILL.md')), 'zip-b@1.0.0 安装');
  });

  await step('install github:owner/repo（本地服务）', async () => {
    const a = await cliGithub(['install', 'github:owner/repo', '--apply'], api);
    check(a.data?.status === 'ok' && existsSync(join(registry, 'gh-c', '2.0.0', 'SKILL.md')), `gh-c@2.0.0 安装（状态 ${a.data?.status ?? a.body.error?.message}）`);
    check(requests.includes('/repos/owner/repo/zipball'), '请求只发往本地服务');
  });

  await step('update 与 update <名> --apply', () => {
    writeFileSync(join(localSrc, 'SKILL.md'), skill('local-a', '1.0.0', 'changed\n'));
    const before = hashTree(registry);
    const u = cli(['update']);
    check(u.code === 0 && u.data?.status === 'checked', 'update 只检查');
    check(JSON.stringify(u.data).includes('local-a'), '检查结果包含 local-a');
    check(hashTree(registry) === before, '未确认不改任何文件');
    const a = cli(['update', 'local-a', '--apply']);
    check(a.data?.status === 'ok', `update local-a --apply 状态 ok（实际 ${a.data?.status}）`);
    check(readFileSync(join(registry, 'local-a', '1.0.0', 'SKILL.md'), 'utf8').includes('changed'), '内容已替换');
    check(existsSync(join(registry, '.backups', 'update')) && readdirSync(join(registry, '.backups', 'update')).some((n) => n.startsWith('local-a@1.0.0.')), '替换前的内容在更新备份里');
  });

  await step('list 与 why', () => {
    const l = cli(['list']);
    const names = (l.data?.rows ?? []).map((r) => r.name).sort();
    check(l.code === 0 && ['gh-c', 'legacy-v', 'local-a', 'zip-b'].every((n) => names.includes(n)), `list 列出 4 个技能（${names.join(', ')}）`);
    const w = cli(['why', 'local-a']);
    check(w.code === 0 && w.data?.status === 'ok', 'why local-a 状态 ok');
  });

  await step('sync 后 uninstall --apply（被订阅时拒绝，--force 后执行）', () => {
    check(cli(['sync']).code === 0, 'sync 建立视图');
    const before = hashTree(registry);
    const r = cli(['uninstall', 'gh-c', '--apply']);
    check(r.data?.status !== 'ok' && hashTree(registry) === before, `未加 --force 时不执行（状态 ${r.data?.status}）`);
    const f = cli(['uninstall', 'gh-c', '--apply', '--force']);
    check(f.data?.status === 'ok' && !existsSync(join(registry, 'gh-c', '2.0.0')), 'gh-c@2.0.0 已卸载');
  });

  await step('restore 与 restore <ID> --apply', () => {
    const l = cli(['restore']);
    const b = (l.data?.backups ?? []).find((x) => x.kind === 'uninstall' && x.name === 'gh-c');
    check(l.data?.status === 'list' && b, `restore 列出卸载备份（共 ${l.data?.backups?.length ?? 0} 份）`);
    const p = cli(['restore', b.id]);
    check(p.data?.status === 'preview' && !existsSync(join(registry, 'gh-c', '2.0.0')), '预览不改动');
    const a = cli(['restore', b.id, '--apply']);
    check(a.data?.status === 'ok' && existsSync(join(registry, 'gh-c', '2.0.0', 'SKILL.md')), 'gh-c@2.0.0 恢复');
    check(cli(['why', 'gh-c']).data?.status === 'ok', 'why gh-c 再次可见');
  });

  await step('doctor 与 doctor --fix', () => {
    // 把 local-a 的视图条目换成悬空的 junction
    const entry = join(view, 'local-a');
    rmSync(entry, { recursive: true, force: true });
    symlinkSync(join(base, 'nowhere'), entry, 'junction');
    const d = cli(['doctor']);
    const items = d.data?.items ?? [];
    check(d.code === 0 && items.some((i) => i.level !== 'ok' && i.name === 'local-a'), 'doctor 报告 local-a 的悬空链接');
    const regBefore = hashTree(registry);
    const cfgBefore = fileHash(sandbox.paths.configFile);
    const f = cli(['doctor', '--fix']);
    check(f.code === 0 && (f.data?.fixed ?? []).some((x) => x.name === 'local-a'), 'doctor --fix 修复 local-a');
    check(statSync(entry).isDirectory() && existsSync(join(entry, 'SKILL.md')), '视图条目重新可用');
    check(fileHash(sandbox.paths.configFile) === cfgBefore, '配置文件逐字节不变');
    check(hashTree(registry) === regBefore, '注册表逐字节不变');
  });
} finally {
  server.close();
  rmSync(base, { recursive: true, force: true });
}

console.log('\n投影文件（不断言，只记录；走查不运行 harness，任何步骤都不写它们）：');
for (const [p, s] of infoBefore) {
  const now = stamp(p);
  console.log(`  ${now === s ? '未变' : '有变化（其他程序写入）'}  ${p.replace(realHome, '~')}`);
}
const bad = results.filter((r) => !r.ok);
console.log(`\n共 ${results.length} 步，${results.length - bad.length} 步通过${bad.length ? `；失败：${bad.map((r) => r.title).join('、')}` : ''}`);
process.exitCode = bad.length ? 1 : 0;

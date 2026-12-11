// 真实 Windows junction 检查（agent-adapter-sdk 任务 6.5）：同一组检查分别在 Node 与 Electron 自带运行时
// （ELECTRON_RUN_AS_NODE=1）里跑一遍。用法（仓库根目录，先 npm run build）：
//   node scripts/real-links-electron.mjs          两个运行时各跑一次并汇总
//   node scripts/real-links-electron.mjs --check  只在当前运行时跑（由上面的方式调用）
// 全部在临时目录内进行；子进程的 USERPROFILE、HOME、APPDATA、LOCALAPPDATA 指向临时目录，
// 并清除 CODEX_HOME、CLAUDE_CONFIG_DIR、CODEBUDDY_CONFIG_DIR，不触碰真实用户目录。
// 子进程是本脚本自己启动的，正常退出；不按进程名结束任何进程。
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = resolve(import.meta.dirname, '..');

async function check() {
  const dist = (p) => import(pathToFileURL(join(repo, 'dist', p)).href);
  const { backupView, restoreView } = await dist('linking/backup.js');
  const { materialize } = await dist('materialize.js');
  const { actionCode } = await dist('sdk/result.js');

  const runtime = process.versions.electron ? `Electron ${process.versions.electron}` : 'Node';
  console.log(`运行时: ${runtime}（node ${process.versions.node}，${process.platform}）`);
  let failed = 0;
  const cases = [];
  const test = (name, fn) => cases.push([name, fn]);

  let root, view, skill;
  const setup = () => {
    root = mkdtempSync(join(tmpdir(), 'real-links-e-'));
    view = join(root, 'view');
    mkdirSync(view, { recursive: true });
    const dir = join(root, 'reg', 'a', '1.0.0');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), '# a');
    writeFileSync(join(dir, 'data.txt'), 'keep me');
    skill = { name: 'a', version: '1.0.0', dir, dependsOn: [] };
  };

  test('创建 junction（无管理员权限）；lstat 为符号链接；realpath 指向目标', () => {
    const at = join(view, 'a');
    symlinkSync(skill.dir, at, 'junction');
    assert.equal(lstatSync(at).isSymbolicLink(), true);
    assert.equal(realpathSync(at), realpathSync(skill.dir));
  });
  test('rmSync 删除 junction 不穿透目标', () => {
    const at = join(view, 'a');
    symlinkSync(skill.dir, at, 'junction');
    rmSync(at, { recursive: true, force: true });
    assert.equal(existsSync(at), false);
    assert.deepEqual(readdirSync(skill.dir).sort(), ['SKILL.md', 'data.txt']);
  });
  test('prune 删除 junction 不穿透目标', () => {
    const at = join(view, 'a');
    symlinkSync(skill.dir, at, 'junction');
    assert.deepEqual(materialize([], 'symlink', true, false, view), [`已移除 ${at}`]);
    assert.deepEqual(readdirSync(skill.dir).sort(), ['SKILL.md', 'data.txt']);
  });
  test('悬空 junction：exists 为假、lstat 可读；prune 跳过', () => {
    const target = join(root, 'vanish');
    mkdirSync(target);
    writeFileSync(join(target, 'SKILL.md'), '# v');
    const at = join(view, 'v');
    symlinkSync(target, at, 'junction');
    rmSync(target, { recursive: true });
    assert.equal(existsSync(at), false);
    assert.equal(lstatSync(at).isSymbolicLink(), true);
    assert.deepEqual(materialize([], 'symlink', true, false, view), []);
    assert.equal(lstatSync(at).isSymbolicLink(), true);
  });
  test('含 junction 的备份只记清单，恢复后仍是 junction', () => {
    const at = join(view, 'a');
    symlinkSync(skill.dir, at, 'junction');
    const bak = backupView(view);
    assert.equal(existsSync(join(bak, 'a')), false);
    rmSync(view, { recursive: true, force: true });
    const out = restoreView(bak, view);
    assert.equal(actionCode(out[1]), 'link.restored');
    assert.equal(lstatSync(at).isSymbolicLink(), true);
    assert.equal(realpathSync(at), realpathSync(skill.dir));
  });
  test('auto 回退链得到链接条目（symlink 或 junction）', () => {
    const out = materialize([skill], 'auto', false, false, view, 'SKILL.md', 'dir', {
      autoOrder: ['symlink', 'junction', 'copy'],
    });
    assert.ok(['link.symlink', 'link.junction'].includes(actionCode(out[0])), out[0]);
    assert.equal(lstatSync(join(view, 'a')).isSymbolicLink(), true);
    assert.deepEqual(readdirSync(view), ['a']);
    console.log(`  （本机实际采用：${actionCode(out[0])}）`);
  });

  for (const [name, fn] of cases) {
    setup();
    try {
      fn();
      console.log(`PASS ${name}`);
    } catch (e) {
      failed++;
      console.log(`FAIL ${name}: ${e.message}`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
  console.log(`合计 ${cases.length} 项，失败 ${failed}`);
  process.exitCode = failed ? 1 : 0;
}

function launch() {
  const sandbox = mkdtempSync(join(tmpdir(), 'real-links-home-'));
  const env = {
    ...process.env,
    USERPROFILE: sandbox,
    HOME: sandbox,
    APPDATA: join(sandbox, 'AppData', 'Roaming'),
    LOCALAPPDATA: join(sandbox, 'AppData', 'Local'),
  };
  delete env.CODEX_HOME;
  delete env.CLAUDE_CONFIG_DIR;
  delete env.CODEBUDDY_CONFIG_DIR;
  const electronPath = createRequire(join(repo, 'package.json'))('electron');
  const self = resolve(import.meta.filename);
  const runs = [
    ['Node', process.execPath, { ...env }],
    ['Electron', electronPath, { ...env, ELECTRON_RUN_AS_NODE: '1' }],
  ];
  let bad = 0;
  for (const [label, exe, e] of runs) {
    console.log(`=== ${label} ===`);
    const r = spawnSync(exe, [self, '--check'], { env: e, encoding: 'utf-8', cwd: repo });
    process.stdout.write(r.stdout ?? '');
    if (r.stderr) process.stdout.write(r.stderr);
    if (r.status !== 0) bad++;
  }
  rmSync(sandbox, { recursive: true, force: true });
  console.log(bad ? `有 ${bad} 个运行时失败` : '两个运行时全部通过');
  process.exitCode = bad ? 1 : 0;
}

if (process.argv.includes('--check')) await check();
else launch();

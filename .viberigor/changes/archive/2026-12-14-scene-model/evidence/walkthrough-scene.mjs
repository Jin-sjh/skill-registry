// scene-model 任务 8.1：沙箱走查。用构建产物 dist/ 在子进程里按真实用法跑一遍：
// 未迁移只读命令零写入 → 失败的 use 不迁移 → migrate 预览与 --apply → 多 Agent use（收窄、MCP 写 JSON 与 TOML、模型三种形状）
// → --scope project 固定与取消 → scene capture → export/import 往返 → restore Codex 投影 → 迁移中途终止后自动复原 → migrate --rollback --apply。
// 子进程的 USERPROFILE、HOME、APPDATA、LOCALAPPDATA 指向临时目录，CODEX_HOME、CLAUDE_CONFIG_DIR、CODEBUDDY_CONFIG_DIR、SKILLS_AGENT 被清除。
// 每步之后检查真实用户目录（各 Agent 的视图、配置、注册表）的存在性、修改时间与条目未变。
// 用法：npm run build 之后 node .viberigor/changes/scene-model/evidence/walkthrough-scene.mjs
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const BIN = join(ROOT, 'dist', 'index.js');
const dist = (p) => pathToFileURL(join(ROOT, 'dist', p)).href;

// ---------- 真实目录监视 ----------
const real = homedir();
const watched = ['.claude', '.codex', '.codebuddy', '.workbuddy', '.agents', '.claude.json', '.skills-registry', '.config/skills', '.config/skills-claude-code', '.config/skills-codex', '.config/skills-codebuddy'].map((p) => join(real, p));
const stamp = (p) => {
  if (!existsSync(p)) return 'absent';
  const st = lstatSync(p);
  return st.isDirectory() ? `dir mtime=${st.mtimeMs} entries=${readdirSync(p).sort().join('|')}` : `file mtime=${st.mtimeMs} size=${st.size}`;
};
const realBefore = new Map(watched.map((p) => [p, stamp(p)]));

let failed = false;
const results = [];
const fail = (m) => { failed = true; console.log(`  ✗ ${m}`); };
const check = (c, m) => { if (c) console.log(`  ✓ ${m}`); else fail(m); return c; };
function assertRealUntouched() {
  for (const [p, s] of realBefore) if (stamp(p) !== s) fail(`真实目录发生变化 ${p}`);
}

// ---------- 沙箱 ----------
function makeEnv(home) {
  const env = { ...process.env, USERPROFILE: home, HOME: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local') };
  for (const k of ['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CODEBUDDY_CONFIG_DIR', 'SKILLS_AGENT', 'SKILLS_NO_MIGRATE', 'SKILLS_LEGACY_WRITES']) delete env[k];
  return env;
}
const w = (p, c) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, c); };
// baseline-final 形态的旧配置：workbuddy 有场景、harness 与 MCP，claude-code 有一份，codex 检测到但未配置
function legacyHome(base, name) {
  const home = join(base, name);
  const project = join(home, 'proj');
  for (const s of ['alpha', 'beta']) w(join(home, '.skills-registry', s, '1.0.0', 'SKILL.md'), `---\nname: ${s}\nversion: 1.0.0\n---\n# ${s}\n`);
  mkdirSync(join(home, '.workbuddy', 'skills'), { recursive: true });
  mkdirSync(join(home, '.claude', 'skills'), { recursive: true });
  mkdirSync(join(home, '.codex'), { recursive: true });
  mkdirSync(join(project, '.git'), { recursive: true });
  w(join(home, '.config', 'skills', 'config.toml'), 'active_scene = "work"\nmode = "lenient"\nlink = "copy"\n\n[scenes.general]\nglobal = []\n\n[scenes.work]\nglobal = ["alpha"]\n');
  w(join(home, '.config', 'skills-claude-code', 'config.toml'), 'active_scene = "general"\nmode = "lenient"\nlink = "copy"\n\n[scenes.general]\nglobal = []\n');
  w(join(home, '.codex', 'config.toml'), '# 用户手写\nmodel_provider = "x"\n\n[profiles.mine]\nmodel = "keep"\n');
  return { home, project, env: makeEnv(home) };
}
const run = (sb, args, extra = {}) => {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd: extra.cwd ?? sb.project, env: { ...sb.env, ...(extra.env ?? {}) }, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr, all: r.stdout + r.stderr };
};
const json = (sb, args, extra) => { const r = run(sb, [...args, '--json'], extra); try { return { ...r, data: JSON.parse(r.out).data }; } catch { return { ...r, data: undefined }; } };
const tree = (root) => {
  const out = [];
  const walk = (d) => { for (const n of readdirSync(d).sort()) { const a = join(d, n); const st = lstatSync(a); if (st.isDirectory()) walk(a); else out.push(`${a}:${st.size}:${readFileSync(a, 'utf8').length}`); } };
  walk(root);
  return out.join('\n');
};
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');

async function step(title, fn) {
  console.log(`\n[${results.length + 1}] ${title}`);
  const before = failed; failed = false;
  try { await fn(); } catch (e) { fail(`异常：${e?.stack ?? e}`); }
  assertRealUntouched();
  if (!failed) console.log('  ✓ 真实用户目录未变');
  results.push({ title, ok: !failed });
  failed = failed || before;
}

const base = mkdtempSync(join(tmpdir(), 'sm-walkthrough-'));
const sb = legacyHome(base, 'main');
const { home } = sb;
const wbFile = join(home, '.config', 'skills', 'workbench.toml');
const wbCfg = join(home, '.config', 'skills', 'config.toml');
const origCfg = read(wbCfg);
const origCfgCc = read(join(home, '.config', 'skills-claude-code', 'config.toml'));
const codexFile = join(home, '.codex', 'config.toml');
const codexOrig = read(codexFile);

try {
  await step('未迁移时的只读命令：零写入，标准错误提示', () => {
    const before = tree(home);
    for (const a of [['list'], ['why', 'alpha'], ['scene', 'list'], ['agent', 'list'], ['config', 'get'], ['store', 'orphans']]) {
      const r = run(sb, a);
      check(r.code === 0 && r.err.includes('skills migrate'), `skills ${a.join(' ')}：成功并提示迁移`);
    }
    check(tree(home) === before, '沙箱内没有任何文件变化');
  });

  await step('失败的 use 不触发迁移', () => {
    const r = run(sb, ['use', 'nosuch']);
    check(/不存在/.test(r.all), `use nosuch 报场景不存在（${r.all.trim().split('\n')[0]}）`);
    check(!existsSync(wbFile) && read(wbCfg) === origCfg, '没有共享场景文件，旧配置逐字节不变');
  });

  await step('migrate 预览不写，--apply 迁移', () => {
    const before = tree(home);
    const p = run(sb, ['migrate']);
    check(p.code === 0 && /预览/.test(p.all) && tree(home) === before, '预览零写入');
    const a = run(sb, ['migrate', '--apply']);
    check(a.code === 0 && existsSync(wbFile), 'apply 写出 workbench.toml');
    check(/schema = "2"/.test(read(wbCfg)) && /schema = "2"/.test(read(join(home, '.config', 'skills-claude-code', 'config.toml'))), '各 Agent 配置为 schema 2');
    check(existsSync(join(home, '.config', 'skills-codex', 'config.toml')), '检测到但未配置的 codex 已建配置');
    check(readdirSync(join(home, '.config', 'skills')).some((n) => n.startsWith('config.toml.pre-scene-model')), '迁移前备份存在');
  });

  await step('多 Agent use：收窄，MCP 写 JSON 与 TOML，模型三种形状', () => {
    check(run(sb, ['use', 'general']).code === 0, 'use general（general 已展开为 alpha、beta）');
    check(existsSync(join(home, '.workbuddy', 'skills', 'beta')), '视图里有 beta');
    check(run(sb, ['mcp', 'add', 'search', '--type', 'stdio', '--command', 'npx', '--args', '-y,mcp-search']).code === 0, 'mcp add search');
    check(run(sb, ['scene', 'add-mcp', 'work', 'search']).code === 0, 'scene add-mcp work search');
    check(run(sb, ['scene', 'set-model', 'work', '--tier', 'pro']).code === 0, 'scene set-model work --tier pro');
    check(run(sb, ['config', 'set', 'tiers.custom.pro', 'wb-model']).code === 0 && run(sb, ['config', 'set', 'tiers.openai.pro', 'gpt-x']).code === 0, '为 custom 与 openai 预设补 pro 档');
    const u = run(sb, ['use', 'work']);
    check(u.code === 0, `use work 成功（${u.all.split('\n').filter((l) => l.includes('==')).join(' ')}）`);
    for (const a of ['.workbuddy', '.claude']) check(!existsSync(join(home, a, 'skills', 'beta')) && existsSync(join(home, a, 'skills', 'alpha')), `${a}：收窄到 alpha`);
    check(JSON.parse(read(join(home, '.workbuddy', '.mcp.json'))).mcpServers?.search, 'workbuddy：.mcp.json 写入 search（JSON）');
    check(JSON.parse(read(join(home, '.claude.json'))).mcpServers?.search, 'claude-code：~/.claude.json 写入 search（JSON）');
    const cx = read(codexFile);
    check(/\[mcp_servers\.search\]/.test(cx) && /^model = "gpt-x"/m.test(cx) && cx.includes('[profiles.mine]') && cx.includes('# 用户手写'), 'codex：TOML 写入 server 与模型，用户手写内容保留');
    check(JSON.parse(read(join(home, '.workbuddy', 'models.json'))).availableModels?.includes('wb-model'), 'workbuddy：models.json 写入模型（codebuddy-models）');
    check(JSON.parse(read(join(home, '.claude', 'settings.json'))).model === 'opus', 'claude-code：settings.json 模型为 opus（claude-settings）');
  });

  await step('--scope project 固定与取消', () => {
    const toml = join(sb.project, '.skills.toml');
    const p = run(sb, ['use', 'general', '--scope', 'project']);
    check(p.code === 0 && /scene = "general"/.test(read(toml)), '项目固定到 general');
    check(existsSync(join(sb.project, '.workbuddy', 'skills', 'beta')), '项目视图含 general 的 beta，全局视图仍不含');
    check(!existsSync(join(home, '.workbuddy', 'skills', 'beta')), '全局视图不变');
    const u = run(sb, ['use', '--scope', 'project', '--unpin']);
    check(u.code === 0 && !/scene = /.test(read(toml)), '取消固定');
  });

  await step('scene capture', () => {
    const p = run(sb, ['scene', 'capture', 'mine', '--from-agent', 'claude-code', '--model-tier', 'pro']);
    check(p.code === 0 && /预览/.test(p.all), `预览：${p.all.split('\n')[0]}`);
    const a = run(sb, ['scene', 'capture', 'mine', '--from-agent', 'claude-code', '--model-tier', 'pro', '--apply']);
    check(a.code === 0 && /\[scenes\.mine\]/.test(read(wbFile)), '--apply 写入场景 mine');
  });

  await step('export 与 import 往返', () => {
    const f = join(base, 'work.toml');
    const e = run(sb, ['scene', 'export', 'work', '--out', f]);
    check(e.code === 0 && /skills-scene\/1/.test(read(f)), '导出 skills-scene/1');
    const before = read(wbFile);
    const i = run(sb, ['scene', 'import', f, '--as', 'work2', '--apply']);
    check(i.code === 0 && /\[scenes\.work2\]/.test(read(wbFile)) && read(wbFile) !== before, '以 work2 导入');
    const s = run(sb, ['scene', 'show', 'work2']).all;
    check(s.includes('alpha') && s.includes('search'), 'work2 的技能与 MCP 与 work 一致');
  });

  await step('restore Codex 投影', () => {
    const l = json(sb, ['restore']);
    const b = (l.data?.backups ?? []).find((x) => x.kind !== 'view' && JSON.stringify(x).includes('config.toml') && JSON.stringify(x).includes('.codex'));
    if (!check(b, '备份列表含 codex 配置的备份')) return;
    const p = json(sb, ['restore', b.id]);
    check(p.data?.status === 'preview', '预览不改动');
    const a = json(sb, ['restore', b.id, '--apply']);
    check(a.data?.status === 'ok', `恢复 ${b.id}`);
    check(!/mcp_servers\.search/.test(read(codexFile)), 'codex 配置回到投影前的内容');
  });

  await step('迁移中途被终止后自动复原', () => {
    const sb2 = legacyHome(base, 'crash');
    const cfgs = ['.config/skills/config.toml', '.config/skills-claude-code/config.toml'].map((p) => [join(sb2.home, p), read(join(sb2.home, p))]);
    const code = `import { collectMigrationInput, planMigration } from ${JSON.stringify(dist('scenes/migrate.js'))};
import { applyMigration } from ${JSON.stringify(dist('scenes/migrate-apply.js'))};
const home = process.env.HOME;
const input = collectMigrationInput({ home, env: process.env, platform: process.platform });
const plan = planMigration(input);
applyMigration({ home, input, plan: plan.plan ?? plan, beforeCommit: () => process.exit(9) });`;
    const k = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: sb2.project, env: sb2.env, encoding: 'utf8' });
    check(k.status === 9, `迁移进程在提交前被终止（退出码 ${k.status}）`);
    check(!existsSync(join(sb2.home, '.config', 'skills', 'workbench.toml')), '没有提交（无 workbench.toml）');
    const d = json(sb2, ['doctor']);
    check((d.data?.items ?? []).some((i) => i.id === 'migration.residue'), 'doctor 报告残留');
    const r = run(sb2, ['use', 'general']);
    check(r.code === 0 && existsSync(join(sb2.home, '.config', 'skills', 'workbench.toml')), '下一条写入命令自动复原并完成迁移');
    const left = readdirSync(join(sb2.home, '.config', 'skills')).filter((n) => /\.pending$|migration-log|\.migrating/.test(n));
    check(left.length === 0, `没有残留的中间文件（${left.join(',') || '无'}）`);
    void cfgs;
  });

  await step('migrate --rollback --apply 复原', () => {
    const p = run(sb, ['migrate', '--rollback']);
    check(p.code === 0 && /预览/.test(p.all), '回退预览');
    const a = run(sb, ['migrate', '--rollback', '--apply']);
    check(a.code === 0, `回退执行：${a.all.split('\n')[0]}`);
    check(read(wbCfg) === origCfg, 'workbuddy 的 config.toml 逐字节复原');
    check(read(join(home, '.config', 'skills-claude-code', 'config.toml')) === origCfgCc, 'claude-code 的 config.toml 逐字节复原');
    check(!existsSync(wbFile) && readdirSync(join(home, '.config', 'skills')).some((n) => n.startsWith('workbench.toml.rolled-back')), '共享文件改名保留');
    check(!existsSync(join(home, '.config', 'skills-codex', 'config.toml')), '迁移时新建的 codex 配置已删除');
  });
} finally {
  void codexOrig;
  rmSync(base, { recursive: true, force: true });
}
console.log(`\n共 ${results.length} 步，${results.filter((r) => r.ok).length} 步通过${results.some((r) => !r.ok) ? `；失败：${results.filter((r) => !r.ok).map((r) => r.title).join('、')}` : ''}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);

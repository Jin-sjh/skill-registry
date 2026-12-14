// 命令行入口（design D4、D5）：只做参数解析、确定 Agent、调用 SDK client、选择渲染器或输出 JSON。
//
// - 业务能力只来自 ../sdk/index.js；默认 Agent 直接用叶子模块 ../agents/resolve.js（不经 barrel）。
// - 默认 Agent：显式（--agent、SKILLS_AGENT）> 按内置顺序第一个已检测到 > workbuddy；命令行没有“记住的选择”。
// - --json：只向标准输出写一份 JSON。成功为 { ok: true, agent, command, data }，data 是 SDK 的返回值
//   （业务失败也在 data 里，以 status 区分，退出码 0）；未处理的异常为 { ok: false, error: { code, message } }，退出码 1。
// - 不带 --json 时文字输出与改造前逐字节相同；未处理的异常照旧抛出（退出码 1 加堆栈）。

import { homedir } from 'node:os';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { explicitAgent, resolveDefaultAgent } from '../agents/resolve.js';
import type { AgentSource } from '../agents/resolve.js';
import { createClient, createWorkbench, findProjectRoot, HARNESS_DEPRECATED, knownAgents, toSdkError } from '../sdk/index.js';
import type { Client, Workbench } from '../sdk/index.js';
import type { MCPDefinition } from '../types.js';
import { renderHarnessAdd, renderHarnessAddMcp, renderHarnessEdit, renderHarnessHelp, renderHarnessList, renderHarnessRestore, renderHarnessUse } from './render/harness.js';
import { err, log } from './render/io.js';
import { renderBackupList, renderRestore } from './render/backups.js';
import { renderMigrate, renderRollback } from './render/migrate.js';
import { renderAgentList, renderConfigGet, renderConfigSet, renderSetAgentPath } from './render/config.js';
import { renderSceneCapture, renderSceneExport, renderSceneImport, renderSceneList, renderSceneShow, renderSceneWrite } from './render/scene.js';
import { renderHealth, renderHealthFix } from './render/health.js';
import { renderInstall, renderUninstall, renderUpdate } from './render/lifecycle.js';
import { renderHelp, renderMcpHelp, renderMcpList, renderMcpRemove } from './render/mcp.js';
import {
  renderBootstrap,
  renderImport,
  renderInitMoved,
  renderInventory,
  renderList,
  renderOrphans,
  renderWhy,
} from './render/registry.js';
import { renderMigrationRequired, renderSceneEdit, renderSceneSync, renderSceneUse, renderSubscription, renderSync, renderUse } from './render/sync.js';

export interface RunOptions {
  env?: Record<string, string | undefined>;
  home?: string;
  cwd?: string;
  fetch?: typeof fetch; // 远程来源的下载，缺省用全局 fetch
  githubApi?: string; // 测试用：GitHub 接口的地址
}

// 一条命令的执行结果：data 给 --json，render 给文字输出。
interface Outcome {
  data: unknown;
  render: () => void;
  warnings?: string[]; // --json 时放在顶层 warnings（scene-management：只读与预览命令的“尚未迁移”提示）
}

// 业务上的“用法错误”：文字模式打印到 stderr，JSON 模式作为 status=usage 的数据（退出码 0，与文字模式一致）。
function usage(...lines: string[]): Outcome {
  return { data: { status: 'usage', usage: lines }, render: () => lines.forEach((l) => err(l)) };
}

function flagVal(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

function firstPositional(flags: string[]): string | undefined {
  return flags.find((flag) => !flag.startsWith('--'));
}

// 剥离全局选项（--agent 及其值、--json），避免其值被误判为命令或名称。
export function parseGlobal(rawArgs: string[]): { args: string[]; json: boolean } {
  const args: string[] = [];
  let json = false;
  for (let i = 0; i < rawArgs.length; i++) {
    if (rawArgs[i] === '--agent') {
      i++;
      continue;
    }
    if (rawArgs[i].startsWith('--agent=')) continue;
    if (rawArgs[i] === '--json') {
      json = true;
      continue;
    }
    args.push(rawArgs[i]);
  }
  return { args, json };
}

interface Session {
  agent: { name: string; source: AgentSource };
  agentFlag?: string; // 命令行上写的 --agent（不含环境变量）；list 用它过滤
  client: () => Client; // 按需创建：帮助等命令不需要 client
  workbench: () => Workbench; // scene-model 多 Agent 入口
  explicit: boolean; // 显式指定了 Agent（--agent 或 SKILLS_AGENT）
  cwd: string;
  net: { fetch?: typeof fetch; githubApi?: string };
}

const USE_USAGE = [
  '用法: skills use <scene> [--scope global|project] [--keep] [--adopt] [--dry-run]',
  '       skills use --scope project --unpin',
];

function subscription(s: Session, action: 'add' | 'remove', name: string | undefined, flags: string[]): Outcome {
  if (!name) {
    return usage(`用法: skills ${action} <name> [--project] [--scene <scene>] [--override]`);
  }
  // scene-model（任务 7.8）：走新模型；尚未迁移时由触发表先校验再自动迁移。
  // 只有内部的旧写入模式（SKILLS_LEGACY_WRITES，测试构造迁移前配置用）沿用旧实现。
  const w = s.workbench();
  if (w.legacy()) {
    const c = s.client();
    const project = flags.includes('--project');
    const scene = flags.includes('--scene') ? String(flagVal(flags, '--scene')) : c.scene.list().active;
    const result = action === 'add' ? c.scene.add(name, { project, scene }) : c.scene.remove(name, { project, scene });
    return { data: result, render: () => renderSubscription(action, name, result) };
  }
  const opts = {
    ...(flags.includes('--scene') ? { scene: String(flagVal(flags, '--scene')) } : {}),
    project: flags.includes('--project'),
    override: flags.includes('--override'),
  };
  const r = action === 'add' ? w.add(name, opts) : w.remove(name, opts);
  return { data: r, render: () => renderSceneEdit(r, s.explicit) };
}

// scene-model（任务 7.3）：harness 命令族多输出一行过期提示（标准错误），其余输出不变
function harnessCommand(s: Session, sub: string | undefined, args: string[]): Outcome {
  const o = harnessCommandInner(s, sub, args);
  return { ...o, render: () => (err(HARNESS_DEPRECATED), o.render()) };
}

function harnessCommandInner(s: Session, sub: string | undefined, args: string[]): Outcome {
  const name = args[0];
  const rest = args.slice(1);
  switch (sub) {
    case 'list': {
      const r = s.client().harness.list();
      return { data: r, render: () => renderHarnessList(r) };
    }
    case 'use': {
      if (!name) return usage('用法: skills harness use <name> [--dry-run]');
      const dryRun = rest.includes('--dry-run');
      const c = s.client();
      const r = c.harness.use(name, { dryRun });
      return { data: r, render: () => renderHarnessUse(name, r, dryRun, c.context.adapter.name) };
    }
    case 'add': {
      if (!name) return usage('用法: skills harness add <name> [--scene <s>]');
      const r = s.client().harness.add(name, { scene: flagVal(rest, '--scene') });
      return { data: r, render: () => renderHarnessAdd(name, r) };
    }
    case 'remove': {
      if (!name) return usage('用法: skills harness remove <name>');
      const r = s.client().harness.remove(name);
      return { data: r, render: () => renderHarnessEdit(name, r, `已删除 harness ${name}（MCP 定义库与 scene 不受影响）`) };
    }
    case 'set-model': {
      const model = rest[0];
      if (!name || !model) return usage('用法: skills harness set-model <name> <model>');
      const r = s.client().harness.setModel(name, model);
      return { data: r, render: () => renderHarnessEdit(name, r, `harness ${name} 模型设为 ${model}`) };
    }
    case 'set': {
      if (!name) return usage('用法: skills harness set <name> --scene <s>');
      const scene = flagVal(rest, '--scene');
      if (!scene) return usage('用法: skills harness set <name> --scene <s>');
      const r = s.client().harness.setScene(name, scene);
      return { data: r, render: () => renderHarnessEdit(name, r, `harness ${name} 绑定场景设为 ${scene}`) };
    }
    case 'add-mcp': {
      if (!name) return usage('用法: skills harness add-mcp <name> --mcp <m>');
      const mcpName = flagVal(rest, '--mcp');
      if (!mcpName) return usage('用法: skills harness add-mcp <name> --mcp <m>');
      const r = s.client().harness.addMcp(name, mcpName);
      return { data: r, render: () => renderHarnessAddMcp(name, mcpName, r) };
    }
    case 'remove-mcp': {
      if (!name) return usage('用法: skills harness remove-mcp <name> --mcp <m>');
      const mcpName = flagVal(rest, '--mcp');
      if (!mcpName) return usage('用法: skills harness remove-mcp <name> --mcp <m>');
      const r = s.client().harness.removeMcp(name, mcpName);
      return {
        data: r,
        render: () => renderHarnessEdit(name, r, `harness ${name} 已移除 MCP server ${mcpName}（下次 harness use 生效）`),
      };
    }
    case 'restore': {
      if (!name) return usage('用法: skills harness restore <name>');
      const r = s.client().harness.restore(name);
      return { data: r, render: () => renderHarnessRestore(name, r) };
    }
    default:
      return { data: { status: 'help', topic: 'harness' }, render: renderHarnessHelp };
  }
}

function mcpAdd(s: Session, name: string | undefined, args: string[]): Outcome {
  if (!name) {
    return usage(
      '用法: skills mcp add <name> --type stdio --command npx --args a,b [--env K=V]... [--server-name <名>] [--description <desc>]',
      '       skills mcp add <name> --type remote --url <url>',
    );
  }
  const c = s.client();
  // 先查重名，再校验参数（与原实现的错误优先级一致）
  const duplicate = () => ({
    data: { status: 'duplicate' },
    render: () => err(`MCP 定义 ${name} 已存在。`),
  });
  if (c.mcp.list().some((d) => d.name === name)) return duplicate();
  const type = flagVal(args, '--type') === 'remote' ? 'remote' : 'stdio';
  const def: MCPDefinition = { name, type };
  const invalid = (message: string): Outcome => ({ data: { status: 'invalid', message }, render: () => err(message) });
  if (type === 'remote') {
    def.url = flagVal(args, '--url');
    if (!def.url) return invalid('remote 类型需要 --url。');
  } else {
    def.command = flagVal(args, '--command');
    if (!def.command) return invalid('stdio 类型需要 --command。');
    const argsStr = flagVal(args, '--args');
    if (argsStr) def.args = argsStr.split(',').map((x) => x.trim()).filter(Boolean);
  }
  const env = parseEnvFlags(args);
  if (env.env) def.env = env.env;
  const desc = flagVal(args, '--description');
  if (desc) def.description = desc;
  const serverName = flagVal(args, '--server-name');
  const result = c.mcp.add(serverName ? { ...def, server_name: serverName } : def);
  if (result.status === 'duplicate') return duplicate();
  if (result.status === 'migration-required') return { data: result, render: renderMigrationRequired };
  return {
    data: result,
    render: () => {
      log(`已注册 MCP 定义 ${name}（type=${type}）`);
      if (env.hint) err(env.hint);
    },
  };
}

// --env 可重复，每个按第一个 = 切分，值可含逗号（scene-model 任务 5.2）。只有一个 --env 时不再按逗号切分；
// 值里出现 ,<标识符>= 时提示改用重复的 --env。
function parseEnvFlags(args: string[]): { env?: Record<string, string>; hint?: string } {
  const values = args.flatMap((a, i) => (a === '--env' && args[i + 1] !== undefined ? [args[i + 1]] : []));
  if (!values.length) return {};
  const env: Record<string, string> = {};
  for (const v of values) {
    const eq = v.indexOf('=');
    if (eq <= 0) continue;
    env[v.slice(0, eq).trim()] = v.slice(eq + 1);
  }
  const hint =
    values.length === 1 && /,[A-Za-z_][A-Za-z0-9_]*=/.test(values[0])
      ? `提示：--env ${values[0]} 按单个变量保存。如要多个变量，请重复 --env（例如 --env A=1 --env B=2）`
      : undefined;
  return { env, hint };
}

function mcpEdit(s: Session, name: string | undefined, args: string[]): Outcome {
  if (!name) return usage('用法: skills mcp edit <name> [--type stdio|remote] [--command c] [--args a,b] [--env K=V ...] [--url u] [--description d] [--server-name n]');
  const patch: Record<string, unknown> = {};
  const type = flagVal(args, '--type');
  if (type === 'stdio' || type === 'remote') patch.type = type;
  for (const [flag, key] of [['--command', 'command'], ['--url', 'url'], ['--description', 'description'], ['--server-name', 'server_name']] as const) {
    const v = flagVal(args, flag);
    if (v !== undefined) patch[key] = v;
  }
  const argsStr = flagVal(args, '--args');
  if (argsStr !== undefined) patch.args = argsStr.split(',').map((x) => x.trim()).filter(Boolean);
  const env = parseEnvFlags(args);
  if (env.env) patch.env = env.env;
  const r = s.client().mcp.edit(name, patch);
  return {
    data: r,
    render: () => {
      if (r.status === 'migration-required') err('配置尚未迁移到场景模型：先运行 skills migrate 预览，skills migrate --apply 执行。');
      else if (r.status === 'missing') err(`MCP 定义 ${name} 不存在。`);
      else {
        log(`已修改 MCP 定义 ${name}（使用它的场景下次 skills use 生效）`);
        if (env.hint) err(env.hint);
      }
    },
  };
}

function mcpCommand(s: Session, sub: string | undefined, args: string[]): Outcome {
  switch (sub) {
    case 'add':
      return mcpAdd(s, args[0], args.slice(1));
    case 'list': {
      const r = s.client().mcp.list();
      return { data: r, render: () => renderMcpList(r) };
    }
    case 'remove': {
      const name = args[0];
      if (!name) return usage('用法: skills mcp remove <name> [--force]');
      const r = s.client().mcp.remove(name, { force: args.includes('--force') });
      return { data: r, render: () => renderMcpRemove(name, r) };
    }
    case 'edit':
      return mcpEdit(s, args[0], args.slice(1));
    default:
      return { data: { status: 'help', topic: 'mcp' }, render: renderMcpHelp };
  }
}

// install <来源> [--skill <名>]... [--all] [--apply]：--skill 的值不算来源。
async function installCommand(s: Session, flags: string[]): Promise<Outcome> {
  const skills: string[] = [];
  let source: string | undefined;
  for (let i = 0; i < flags.length; i++) {
    if (flags[i] === '--skill') {
      if (flags[i + 1] !== undefined) skills.push(flags[i + 1]);
      i++;
    } else if (!flags[i].startsWith('--')) source ??= flags[i];
  }
  if (!source) return usage('用法: skills install <来源> [--skill <名>]... [--all] [--apply]');
  // 本地路径按当前目录解析（服务层不读 process.cwd()）；github: 与 http(s) 地址原样传入
  const r = await s.client().registry.install({
    ...s.net,
    source: /^(github:|https?:\/\/)/i.test(source) ? source : resolve(s.cwd, source),
    apply: flags.includes('--apply'),
    skills,
    all: flags.includes('--all'),
  });
  return { data: r, render: () => renderInstall(r) };
}

// 孤立版本：store orphans、list --orphans、store prune（旧名）共用。只读。
function orphansOutcome(s: Session, renamed: boolean): Outcome {
  const orphans = s.client().registry.orphans();
  return {
    data: renamed ? { orphans, renamedTo: 'store orphans' } : { orphans },
    render: () => renderOrphans(orphans, renamed),
  };
}

// 可重复的选项：--skip-agent a --skip-agent b
function flagVals(args: string[], flag: string): string[] {
  return args.flatMap((a, i) => (a === flag && args[i + 1] !== undefined ? [args[i + 1]] : []));
}

const SCENE_USAGE = [
  '用法: skills scene list',
  '       skills scene show <名>',
  '       skills scene add <名> [--from <场景>]',
  '       skills scene remove <名>',
  '       skills scene rename <旧名> <新名>',
  '       skills scene set-model <名> --tier <lite|standard|pro|fast|max> [--override]',
  '       skills scene add-mcp <名> <定义> [--override]',
  '       skills scene remove-mcp <名> <定义> [--override]',
  '       skills scene capture <名> --from-agent <agent> [--model-tier <档位> | --keep-model] [--apply]',
  '       skills scene export <名> [--out <文件>] [--allow-secrets]',
  '       skills scene import <文件> [--as <名>] [--apply]',
];

function sceneCommand(s: Session, sub: string | undefined, args: string[]): Outcome {
  const pos = args.filter((a, i) => !a.startsWith('--') && !['--from', '--tier', '--from-agent', '--model-tier', '--out', '--as'].includes(args[i - 1]));
  const [name, second] = pos;
  const override = args.includes('--override');
  const c = (): Client => s.client();
  const write = (r: { status: string }, ok: string): Outcome => ({ data: r, render: () => renderSceneWrite(r, ok) });
  switch (sub) {
    case 'list': {
      const r = c().scene.listScenes();
      return { data: r, render: () => renderSceneList(r) };
    }
    case 'show': {
      if (name === undefined) return usage(...SCENE_USAGE);
      const r = c().scene.show(name);
      return { data: r, render: () => renderSceneShow(r) };
    }
    case 'add': {
      if (name === undefined) return usage(...SCENE_USAGE);
      const from = flagVal(args, '--from');
      return write(c().scene.addScene(name, from !== undefined ? { from } : {}), from !== undefined ? `已新建场景 ${name}（复制自 ${from} 的共享定义）` : `已新建场景 ${name}`);
    }
    case 'remove':
      if (name === undefined) return usage(...SCENE_USAGE);
      return write(c().scene.removeScene(name), `已删除场景 ${name}`);
    case 'rename': {
      if (name === undefined || second === undefined) return usage(...SCENE_USAGE);
      const r = c().scene.rename(name, second);
      return {
        data: r,
        render: () => {
          renderSceneWrite(r, `场景 ${name} 已改名为 ${second}`);
          if (r.status !== 'ok') return;
          if (r.agents.length) log(`  已改写这些 Agent 的当前场景与覆盖：${r.agents.join(', ')}`);
          for (const p of r.projects) log(`  已改写已登记项目：${p}`);
          log('  未登记的项目无法检查：其中 .skills.toml 引用旧名的需要手工修改（在项目里运行 skills use <场景> --scope project 即登记）');
        },
      };
    }
    case 'set-model': {
      const tier = flagVal(args, '--tier');
      if (name === undefined || tier === undefined) return usage(...SCENE_USAGE);
      return write(c().scene.setModel(name, { tier, override }), `场景 ${name} 的模型档位设为 ${tier}${override ? `（${s.agent.name} 的覆盖）` : ''}`);
    }
    case 'add-mcp':
    case 'remove-mcp': {
      if (name === undefined || second === undefined) return usage(...SCENE_USAGE);
      const r = sub === 'add-mcp' ? c().scene.addMcp(name, second, { override }) : c().scene.removeMcp(name, second, { override });
      return write(r, `场景 ${name} ${sub === 'add-mcp' ? '已启用' : '已停用'} MCP ${second}${override ? `（${s.agent.name} 的覆盖）` : ''}（下次 skills use 生效）`);
    }
    case 'export': {
      if (name === undefined) return usage(...SCENE_USAGE);
      const out = flagVal(args, '--out');
      const r = c().scene.export(name, { ...(out ? { out: resolve(s.cwd, out) } : {}), allowSecrets: args.includes('--allow-secrets') });
      return { data: r, render: () => renderSceneExport(r) };
    }
    case 'import': {
      if (name === undefined) return usage(...SCENE_USAGE);
      const file = resolve(s.cwd, name);
      let text: string;
      try {
        text = readFileSync(file, 'utf8');
      } catch (e) {
        const r = { status: 'invalid-file' as const, reason: `无法读取 ${file}（${e instanceof Error ? e.message.split('\n')[0] : String(e)}）` };
        return { data: r, render: () => renderSceneImport(r) };
      }
      const as = flagVal(args, '--as');
      const r = c().scene.import(text, { ...(as !== undefined ? { as } : {}), apply: args.includes('--apply') });
      return { data: r, render: () => renderSceneImport(r) };
    }
    case 'capture': {
      const fromAgent = flagVal(args, '--from-agent');
      const modelTier = flagVal(args, '--model-tier');
      if (name === undefined || !fromAgent || (modelTier !== undefined && args.includes('--keep-model'))) return usage(...SCENE_USAGE);
      const r = c().scene.capture(name, { fromAgent, ...(modelTier !== undefined ? { modelTier } : {}), keepModel: args.includes('--keep-model'), apply: args.includes('--apply') });
      return { data: r, render: () => renderSceneCapture(r) };
    }
    default:
      return usage(...SCENE_USAGE);
  }
}

const CONFIG_USAGE = ['用法: skills config get [<键>] [--agent <名>]', '       skills config set <键> <值> [--agent <名>]', '键: mode、link、share-registry、tier-preset（按 Agent）；tiers.<预设>.<档位>（共享）'];

function configCommand(s: Session, flags: string[]): Outcome {
  const pos = flags.filter((a, i) => !a.startsWith('--') && flags[i - 1] !== '--agent');
  const [sub, key, value] = pos;
  if (sub === 'get') {
    const r = s.client().config.get(key);
    return { data: r, render: () => renderConfigGet(r) };
  }
  if (sub === 'set' && key !== undefined && value !== undefined) {
    const r = s.client().config.set(key, value);
    return { data: r, render: () => renderConfigSet(r) };
  }
  return usage(...CONFIG_USAGE);
}

const AGENT_USAGE = ['用法: skills agent list', '       skills agent set-path <agent> <skills|mcp|model> <路径>'];

function agentCommand(s: Session, flags: string[]): Outcome {
  const pos = flags.filter((a, i) => !a.startsWith('--') && flags[i - 1] !== '--agent');
  const [sub, agent, facet, path] = pos;
  if (sub === 'list') {
    const r = s.client().config.agents();
    return { data: r, render: () => renderAgentList(r) };
  }
  if (sub === 'set-path' && agent && facet && path) {
    const r = s.client().config.setAgentPath(agent, facet, path);
    return { data: r, render: () => renderSetAgentPath(r) };
  }
  return usage(...AGENT_USAGE);
}

function migrateCommand(s: Session, flags: string[]): Outcome {
  const apply = flags.includes('--apply');
  if (flags.includes('--rollback')) {
    const r = s.client().migrate.rollback({ apply });
    return { data: r, render: () => renderRollback(r) };
  }
  const renames: Record<string, string> = {};
  for (const v of flagVals(flags, '--rename')) {
    const i = v.lastIndexOf('=');
    if (i <= 0) return usage('用法: skills migrate [--apply] [--skip-agent <名>]... [--rename <旧名>=<新名>]... | --rollback [--apply]');
    renames[v.slice(0, i)] = v.slice(i + 1);
  }
  const r = s.client().migrate.run({ apply, skipAgents: flagVals(flags, '--skip-agent'), renames });
  return { data: r, render: () => renderMigrate(r) };
}

// scene-model（任务 7.8）：读命令在尚未迁移时先在标准错误输出一行提示（scene list/show/export 由各自的渲染输出）
function isReadCommand(command: string, flags: string[]): boolean {
  if (command === 'list' || command === 'why' || command === 'store') return true;
  if (command === 'harness' || command === 'agent') return flags[0] === 'list';
  return command === 'config' && flags[0] === 'get';
}

// 预览命令（--dry-run）同样不写文件，使用内存中的迁移结果
const isPreview = (command: string, flags: string[]): boolean => flags.includes('--dry-run') && ['use', 'sync', 'add', 'remove'].includes(command);
// scene list/show/export 的文字提示由各自的渲染输出，这里只补 --json 的 warnings
const isSceneRead = (command: string, flags: string[]): boolean => command === 'scene' && ['list', 'show', 'export'].includes(flags[0]);

function dispatch(s: Session, command: string, flags: string[], home: string | undefined): Outcome | Promise<Outcome> {
  const text = isReadCommand(command, flags) || isPreview(command, flags);
  if (!(text || isSceneRead(command, flags)) || s.workbench().legacy()) return dispatchCommand(s, command, flags, home);
  const notice = s.client().migrate.notice();
  const o = dispatchCommand(s, command, flags, home) as Outcome;
  if (!notice) return o;
  return { ...o, warnings: [notice], render: text ? () => (err(notice), o.render()) : o.render };
}

function dispatchCommand(s: Session, command: string, flags: string[], home: string | undefined): Outcome | Promise<Outcome> {
  const name = firstPositional(flags);
  switch (command) {
    case 'init': {
      // 只做首次引导；旧的 --apply / --project 仍被接受，但只提示改用 import
      const moved = ['--project', '--apply'].filter((f) => flags.includes(f));
      if (moved.length > 0) {
        const use = ['import', ...moved].join(' ');
        return { data: { status: 'moved', use }, render: () => renderInitMoved(use) };
      }
      const r = s.client().registry.init();
      return { data: r, render: () => renderBootstrap(r) };
    }
    case 'import': {
      const apply = flags.includes('--apply');
      const r = s.client().registry.import({ apply, projectOnly: flags.includes('--project') });
      return { data: r, render: () => renderImport(r, apply) };
    }
    case 'install':
      return installCommand(s, flags);
    case 'update':
      return s
        .client()
        .registry.update({ ...s.net, name, apply: flags.includes('--apply') })
        .then((r) => ({ data: r, render: () => renderUpdate(r) }));
    case 'uninstall': {
      if (!name) return usage('用法: skills uninstall <名>[@版本] [--force] [--apply]');
      const r = s.client().registry.uninstall({ target: name, apply: flags.includes('--apply'), force: flags.includes('--force') });
      return { data: r, render: () => renderUninstall(r) };
    }
    case 'use': {
      // scene-model（任务 7.8）：总是走新模型；尚未迁移时由触发表先校验再自动迁移
      const scene = flags.find((f, i) => !f.startsWith('--') && flags[i - 1] !== '--scope');
      const scope = flagVal(flags, '--scope');
      const unpin = flags.includes('--unpin');
      if (flags.includes('--scope') && scope !== 'global' && scope !== 'project') return usage(...USE_USAGE, '--scope 只接受 global 或 project');
      if (unpin && scope !== 'project') return usage(...USE_USAGE, '--unpin 只能与 --scope project 一起使用');
      if (!scene && !unpin) return usage(...USE_USAGE);
      if (s.workbench().legacy()) {
        const r = s.client().scene.use(scene!);
        return { data: r, render: () => renderUse(scene!, r) };
      }
      const r = s.workbench().use(unpin ? undefined : scene, {
        keep: flags.includes('--keep'),
        dryRun: flags.includes('--dry-run'),
        adopt: flags.includes('--adopt'),
        ...(scope ? { scope: scope as 'global' | 'project' } : {}),
        unpin,
      });
      return { data: r, render: () => renderSceneUse(scene, r, s.explicit) };
    }
    case 'sync': {
      if (!flags.includes('--restore') && !s.workbench().legacy()) {
        const r = s.workbench().sync({
          prune: flags.includes('--prune'),
          dryRun: flags.includes('--dry-run'),
          globalOnly: flags.includes('--global'),
          projectOnly: flags.includes('--project'),
        });
        return { data: r, render: () => renderSceneSync(r, s.explicit) };
      }
      const c = s.client();
      const projectOnly = flags.includes('--project');
      const restore = flags.includes('--restore') ? flags[flags.indexOf('--restore') + 1] : undefined;
      const r = restore
        ? c.sync.restore(restore, projectOnly ? 'project' : 'global')
        : c.sync.run({
            prune: flags.includes('--prune'),
            dryRun: flags.includes('--dry-run'),
            globalOnly: flags.includes('--global'),
            projectOnly,
          });
      return { data: r, render: () => renderSync(r) };
    }
    case 'add':
    case 'remove':
      return subscription(s, command, name, flags);
    case 'list': {
      if (flags.includes('--orphans')) return orphansOutcome(s, false);
      if (flags.includes('--effective')) {
        // 改动前 list 的输出：当前 Agent 的全局、项目、有效三组解析结果
        const r = s.client().scene.effective();
        return { data: r, render: () => renderList(s.agent.name, r) };
      }
      const scene = flags.includes('--scene') ? (flagVal(flags, '--scene') ?? '') : undefined;
      const r = s.client().registry.list({ scene, agent: s.agentFlag });
      return { data: r, render: () => renderInventory(r) };
    }
    case 'why': {
      if (!name) return usage('用法: skills why <name>');
      const r = s.client().registry.why(name);
      return { data: r, render: () => renderWhy(r) };
    }
    case 'restore': {
      if (!name) {
        const list = s.client().backups.list();
        return { data: { status: 'list', backups: list }, render: () => renderBackupList(list) };
      }
      const r = s.client().backups.restore(name, { apply: flags.includes('--apply') });
      return { data: r, render: () => renderRestore(r) };
    }
    case 'doctor': {
      if (flags.includes('--fix')) {
        const fixed = s.client().doctor.fix();
        return { data: fixed, render: () => renderHealthFix(fixed) };
      }
      const r = s.client().doctor.check();
      return { data: r, render: () => renderHealth(r) };
    }
    case 'store': {
      // store prune 是旧名：输出相同并多一行改名提示；任何参数都不会删除
      if (flags[0] !== 'orphans' && flags[0] !== 'prune') return usage('用法: skills store orphans');
      return orphansOutcome(s, flags[0] === 'prune');
    }
    case 'config':
      return configCommand(s, flags);
    case 'agent':
      return agentCommand(s, flags);
    case 'migrate':
      return migrateCommand(s, flags);
    case 'scene':
      return sceneCommand(s, flags[0], flags.slice(1));
    case 'harness':
      return harnessCommand(s, flags[0], flags.slice(1));
    case 'mcp':
      return mcpCommand(s, flags[0], flags.slice(1));
    default: {
      const agents = knownAgents({ home });
      return { data: { status: 'help', agents }, render: () => renderHelp(agents) };
    }
  }
}

// 返回退出码；需要下载的命令（install、update）返回 Promise。文字模式下的未处理异常照旧抛出（由 Node 打印堆栈并以 1 退出）。
export function run(rawArgs: string[], opts: RunOptions = {}): number | Promise<number> {
  const env = opts.env ?? process.env;
  const { args, json } = parseGlobal(rawArgs);
  const command = args[0] ?? '';
  const flags = args.slice(1);
  const fail = (e: unknown): number => {
    if (!json) throw e;
    const error = toSdkError(e);
    console.log(JSON.stringify({ ok: false, error: { code: error.code, message: error.message } }, null, 2));
    return 1;
  };
  try {
    const resolved = resolveDefaultAgent({ argv: ['node', 'skills', ...rawArgs], env, home: opts.home });
    let client: Client | undefined;
    const cwd = opts.cwd ?? process.cwd();
    const session: Session = {
      cwd,
      net: { fetch: opts.fetch, githubApi: opts.githubApi },
      agent: { name: resolved.name, source: resolved.source },
      agentFlag: explicitAgent(['node', 'skills', ...rawArgs], {}),
      explicit: Boolean(explicitAgent(['node', 'skills', ...rawArgs], env)),
      workbench: () =>
        createWorkbench({
          home: opts.home ?? homedir(),
          env: { ...env },
          projectRoot: findProjectRoot(cwd),
          agent: explicitAgent(['node', 'skills', ...rawArgs], {}),
        }),
      client: () =>
        (client ??= createClient({
          agent: resolved.name,
          projectRoot: findProjectRoot(cwd),
          home: opts.home,
          env: { ...env },
        })),
    };
    const finish = (outcome: Outcome): number => {
      if (json) {
        console.log(JSON.stringify({ ok: true, agent: session.agent, command: command || null, data: outcome.data, ...(outcome.warnings?.length ? { warnings: outcome.warnings } : {}) }, null, 2));
      } else {
        outcome.render();
      }
      return 0;
    };
    const outcome = dispatch(session, command, flags, opts.home);
    return outcome instanceof Promise ? outcome.then(finish, fail) : finish(outcome);
  } catch (e) {
    return fail(e);
  }
}

// 同步命令用。install、update 需要下载，请用 runCliAsync。
export function runCli(rawArgs: string[], opts: RunOptions = {}): number {
  const r = run(rawArgs, opts);
  if (typeof r !== 'number') {
    r.catch(() => undefined);
    throw new Error('该命令是异步的，请用 runCliAsync');
  }
  return r;
}

export async function runCliAsync(rawArgs: string[], opts: RunOptions = {}): Promise<number> {
  return run(rawArgs, opts);
}

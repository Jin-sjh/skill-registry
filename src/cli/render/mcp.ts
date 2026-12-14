// mcp 子命令与无参帮助的文字输出（与改造前 index.ts 逐字相同；无参帮助只改了“默认 Agent”一句）。
import type { Client } from '../../sdk/index.js';
import { err, log } from './io.js';

type McpList = ReturnType<Client['mcp']['list']>;

export function renderMcpList(defs: McpList): void {
  if (defs.length === 0) {
    log('（MCP 定义库为空。用 skills mcp add <name> 注册。）');
    return;
  }
  for (const d of defs) log(`${d.name}  [${d.type}]  ${d.detail}${d.serverName ? `  （投影名 ${d.serverName}）` : ''}`);
}

type McpRemove = ReturnType<Client['mcp']['remove']>;
type McpRef = { scene: string; agent?: string };
const refText = (r: McpRef) => (r.agent ? `${r.agent} 对场景 ${r.scene} 的覆盖` : `场景 ${r.scene}`);

export function renderMcpRemove(name: string, r: McpRemove): void {
  if (r.status === 'missing') {
    err(`MCP 定义 ${name} 不存在。`);
    return;
  }
  if (r.status === 'referenced') {
    err(`MCP 定义 ${name} 仍被引用，不删除：${r.references.map(refText).join('；')}`);
    err('要连同这些引用一起删除，加 --force');
    return;
  }
  if (r.removedReferences) {
    log(`已删除 MCP 定义 ${name}，并从这些引用中移除：${r.removedReferences.map(refText).join('；')}`);
    return;
  }
  log(`已删除 MCP 定义 ${name}（引用它的 harness 需同步调整）`);
}

export function renderMcpHelp(): void {
  log('mcp 子命令:');
  log('  add <name> --type stdio --command npx [--args a,b] [--env K=V]');
  log('  add <name> --type remote --url <url>');
  log('  list                   列出 MCP 定义库');
  log('  remove <name>          删除 MCP 定义');
}

export function renderHelp(agents: string[]): void {
  log('技能注册表 CLI (pnpm 范式 · 全局/项目/场景三维管理 + harness 环境预设)');
  log(`全局选项: --agent <name>  指定目标 agent（默认按检测选择，兜底 workbuddy）`);
  log(`已内置 agent: ${agents.join(', ')}`);
  log(`自定义 agent: 在 ~/.config/skills/agents.toml 注册（见 docs/RFC-multi-agent-extension.md）`);
  log('命令:');
  log('  init                   首次引导：创建全局配置，列出检测到的 Agent');
  log('  import [--project] [--apply]  把已有视图里的技能导入注册表（默认预览）');
  log('  install <来源> [--skill <名>]... [--all] [--apply]  从本地目录、ZIP 或 GitHub 公开仓库安装到注册表（默认预览）');
  log('                         来源: 路径 | ZIP 地址 | github:owner/repo[/子路径][@ref] | https://github.com/owner/repo[/tree/<ref>/<子路径>]');
  log('  update [<名>] [--apply]  检查有来源记录的技能是否有更新；--apply 须点名，只更新该技能');
  log('  uninstall <名>[@版本] [--force] [--apply]  从注册表卸载一个版本（先备份，默认预览）');
  log('  use <scene>            统一切换 active_scene 并 sync');
  log('  sync [--global|--project] [--prune] [--dry-run]');
  log('  add <name> [--project] [--scene <scene>]');
  log('  remove <name> [--project] [--scene <scene>]');
  log('  list [--scene <名>] [--orphans] [--effective]  注册表里的技能：来源、场景、在各 Agent 的状态（--agent 只看一个 Agent）');
  log('                         --effective 显示当前 Agent 的 global/project/effective 三组');
  log('  why <name>             技能的版本与来源、订阅它的场景、在各 Agent 的状态、依赖关系');
  log('  restore [<序号或 ID>] [--apply]  列出备份；给出序号或 ID 时预览恢复，--apply 执行（先备份当前内容）');
  log('  doctor [--fix]         健康检查：配置、注册表、视图、检出投影、未声明的 depends_on（默认只报告）');
  log('                         --fix 先备份视图，再重建悬空链接、重新复制过期副本；不删除，不改配置与注册表');
  log('  store orphans          列出不被任何场景选中的版本（只读，从不删除；store prune 为旧名）');
  log('  migrate [--apply] [--skip-agent <名>] [--rename <旧>=<新>] | --rollback [--apply]  把旧配置迁移到场景模型（默认预览）')
  log('  harness ...            环境预设切换（harness list 查看子命令）');
  log('  mcp ...                MCP 定义库管理（mcp list 查看子命令）');
  log('带 --apply 的命令默认只预览。备份：每个目标保留最近 20 份，skills restore 查看与恢复。');
}

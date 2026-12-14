// harness 子命令的文字输出（与改造前 index.ts 逐字相同）。
import type { Client, ClientHarnessStep, ProjectionResult } from '../../sdk/index.js';
import { err, log } from './io.js';
import { renderSceneWrite } from './scene.js';
import { renderSync } from './sync.js';

type HarnessList = ReturnType<Client['harness']['list']>;
type HarnessUse = ReturnType<Client['harness']['use']>;
type HarnessRestore = ReturnType<Client['harness']['restore']>;
type HarnessAdd = ReturnType<Client['harness']['add']>;
type HarnessEdit = ReturnType<Client['harness']['remove']>;
type HarnessAddMcp = ReturnType<Client['harness']['addMcp']>;

function outputResult(r: ProjectionResult): void {
  r.actions.forEach((a) => log(a.message));
  r.warnings.forEach((w) => log('⚠️', w));
  r.errors.forEach((e) => err('❌', e));
}

function renderStep(step: ClientHarnessStep): void {
  switch (step.kind) {
    case 'scene':
      if (step.dryRun) {
        log(`[dry-run] 将切换到场景 ${step.scene}（harness ${step.harness}）`);
      } else if (step.sceneMissing) {
        log(`⚠️  harness ${step.harness} 引用的场景 ${step.scene} 不存在，技能视图保持现状`);
      } else {
        log(`已切换到统一场景 ${step.scene}（harness ${step.harness}）`);
      }
      return;
    case 'sync':
      renderSync(step.result);
      return;
    case 'mcp-skipped':
      log(`⚠️  agent ${step.agent} 未配置 MCP 投影路径，跳过 MCP 投影`);
      return;
    case 'mcp':
    case 'model':
      outputResult(step.result);
      return;
    case 'projection':
      step.results.forEach(outputResult);
      step.warnings.forEach((w) => log('⚠️', w));
      return;
  }
}

// agent：当前 Agent 的规范名（决定生效提示）。
export function renderHarnessUse(name: string, result: HarnessUse, dryRun: boolean, agent: string): void {
  if (result.status === 'missing') {
    err(`harness ${name} 不存在。可用 skills harness list 查看，skills harness add <name> 创建。`);
    return;
  }
  if (result.status === 'migration-required') return renderSceneWrite(result, '');
  result.steps.forEach(renderStep);
  // 生效提示
  if (!dryRun) {
    if (agent === 'codebuddy' || agent === 'workbuddy') {
      log('提示：CodeBuddy models.json 变更约 1 秒后热重载；.mcp.json 变更后建议重启会话确认生效。');
    } else if (agent === 'claude-code') {
      log('提示：Claude Code settings.json 变更后需重启会话或运行 /doctor 确认。');
    }
  }
}

export function renderHarnessList({ active, harnesses }: HarnessList): void {
  log(`active_harness: ${active ?? '(未设置)'}`);
  if (harnesses.length === 0) {
    log('（暂无 harness。用 skills harness add <name> [--scene <s>] 创建。）');
    return;
  }
  for (const h of harnesses) {
    const mark = active === h.name ? '*' : ' ';
    const mcp = h.mcp.length ? h.mcp.join(', ') : '-';
    log(`${mark} ${h.name}: scene=${h.scene}  mcp=[${mcp}]  model=${h.model ?? '-'}`);
  }
}

export function renderHarnessAdd(name: string, result: HarnessAdd): void {
  if (result.status === 'duplicate') {
    err(`harness ${name} 已存在。`);
    return;
  }
  if (result.status !== 'ok') return renderSceneWrite(result, '');
  if ('ignoredScene' in result && result.ignoredScene !== undefined) {
    err(`--scene ${String(result.ignoredScene)} 已被忽略：harness 已并入场景，新建的场景 ${name} 就是它本身`);
    log(`已新建场景 ${name}（即 harness ${name}，MCP/模型待配置）`);
    return;
  }
  log(`已创建 harness ${name}（scene=${String(result.scene)}，MCP/模型待配置）`);
}

// 删除、设模型、设场景、移除 MCP：不存在时同一句报错，成功时各自一句。
export function renderHarnessEdit(name: string, result: HarnessEdit, success: string): void {
  if (result.status === 'missing') {
    err(`harness ${name} 不存在。`);
    return;
  }
  if (result.status === 'deprecated') {
    err('harness 已并入场景，不能再绑定其他场景（harness set --scene 已过期）。改用 skills scene …');
    return;
  }
  if (result.status !== 'ok') return renderSceneWrite(result, '');
  log(success);
}

export function renderHarnessAddMcp(name: string, mcpName: string, result: HarnessAddMcp): void {
  if (result.status === 'undefined-mcp') {
    err(`MCP 定义库中没有 ${mcpName}，未加入。先添加：skills mcp add ${mcpName} ...`);
    return;
  }
  if (result.status === 'missing') {
    err(`harness ${name} 不存在。`);
    return;
  }
  if (result.status !== 'ok') return renderSceneWrite(result, '');
  if ('unregistered' in result && result.unregistered) log(`⚠️  MCP 定义 ${mcpName} 未注册，请先 skills mcp add ${mcpName}`);
  log(`harness ${name} 已加入 MCP server ${mcpName}（下次 harness use 生效）`);
}

export function renderHarnessRestore(name: string, result: HarnessRestore): void {
  if (result.status === 'lock-error') {
    err('❌', result.message);
    return;
  }
  if (result.status === 'not-found') {
    err(`未找到 harness ${name} 的投影记录。`);
    return;
  }
  for (const lines of result.restoredFiles) lines.forEach((line) => log(line));
  if (!result.restored) {
    if (result.projectionFiles.length > 0) {
      log(`harness ${name} 的投影无备份记录（投影时目标文件原本不存在，未产生备份）。`);
      log(`如需清理，请手动处理: ${result.projectionFiles.join(', ')}`);
    } else {
      log(`harness ${name} 没有可恢复的投影备份。`);
    }
  }
}

export function renderHarnessHelp(): void {
  log('harness 子命令:');
  log('  list                  列出全部 harness 与当前激活项');
  log('  use <name> [--dry-run] 切换环境（切 scene + 投影 MCP + 投影模型）');
  log('  add <name> [--scene <s>] 新建 harness（绑定场景）');
  log('  remove <name>          删除 harness（不动 MCP 定义库与 scene）');
  log('  set-model <name> <model> 设置期望模型');
  log('  set <name> --scene <s>  修改绑定的场景');
  log('  add-mcp <name> --mcp <m> 加入 MCP 启用列表');
  log('  remove-mcp <name> --mcp <m> 从启用列表移除');
  log('  restore <name>         按投影记录回滚 MCP/模型配置');
}

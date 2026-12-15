// 状态签名：只用 lstat 检查相关文件的大小与修改时间，不读内容。
// 用于桌面端的后台检查：签名没变说明技能目录、视图目录、配置与 lock 都没有外部改动。
import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { projectConfigPath, projectLockPath } from '../config.js';
import { buildContext } from '../sdk/context.js';
import { projectViewOf } from './context.js';

function statSig(p: string): string {
  try {
    const st = lstatSync(p);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return '-';
  }
}

function treeSig(dir: string, marker: string): string {
  if (!existsSync(dir)) return '-';
  const parts = [statSig(dir)];
  let names: string[] = [];
  try {
    names = readdirSync(dir).sort();
  } catch {
    return parts.join('|');
  }
  for (const e of names) {
    const fp = join(dir, e);
    parts.push(`${e}=${statSig(fp)}/${statSig(join(fp, marker))}`);
  }
  return parts.join('|');
}

export function stateSignature(agents: string[], projectRoot?: string): string {
  const parts: string[] = [];
  for (const agent of agents) {
    const ctx = buildContext({ agent, projectRoot });
    const { paths } = ctx;
    parts.push(statSig(paths.configFile), statSig(paths.lockFile), statSig(paths.agentsToml));
    parts.push(treeSig(paths.sharedRegistryDir, paths.skillMarker), treeSig(paths.registryDir, paths.skillMarker), treeSig(paths.viewDir, paths.skillMarker));
    if (projectRoot) {
      parts.push(statSig(projectConfigPath(projectRoot)), statSig(projectLockPath(projectRoot)), treeSig(projectViewOf(ctx, projectRoot), paths.skillMarker));
    }
  }
  return parts.join('\n');
}

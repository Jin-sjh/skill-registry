// 孤立版本（registry-foundation design D11，规格 skill-inventory“孤立版本只读”）：不被任何场景选中的版本。
// 判断范围是共用同一注册表的全部 Agent 的全部场景，加当前项目的 .skills.toml。
// 只读：本文件及它 import 到的全部文件都不调用删除或改名函数（test/static-guards.test.ts 守卫）。移除版本只能用 uninstall。
import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentContext } from '../sdk/context.js';
import { sharedAgents } from './shared-agents.js';

export interface Orphan {
  name: string;
  version: string;
  path: string; // 注册表扫描得到的实际目录
  bytes: number; // 占用空间（不跟随链接）
}

function sizeOf(dir: string): number {
  let total = 0;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = lstatSync(p);
    if (st.isSymbolicLink()) continue;
    total += st.isDirectory() ? sizeOf(p) : st.size;
  }
  return total;
}

export function findOrphans(ctx: AgentContext): Orphan[] {
  const shared = sharedAgents(ctx);
  const referenced = new Set<string>();
  const mark = (skills: Array<{ name: string; version: string }>): void =>
    skills.forEach((s) => referenced.add(`${s.name}@${s.version}`));
  for (const agent of shared.agents) agent.scenes.forEach((s) => mark(s.skills));
  shared.project?.scenes.forEach((s) => mark(s.skills));
  return shared.skills
    .filter((s) => !referenced.has(`${s.name}@${s.version}`))
    .map((s) => ({ name: s.name, version: s.version, path: s.dir, bytes: sizeOf(s.dir) }));
}

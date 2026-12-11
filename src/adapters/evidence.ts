// 证据等级的辅助：哪些等级可以驱动默认行为，以及显示用的标签。

import type { AgentAdapter, Evidence, EvidenceLevel, Surface } from './schema.js';

// 只有 verified / documented / source 的取值可以驱动默认行为。
export function drivesDefault(level: EvidenceLevel): boolean {
  return level === 'verified' || level === 'documented' || level === 'source';
}

export function evidenceLabel(ev: Evidence): string {
  switch (ev.level) {
    case 'verified':
      return '已实测';
    case 'documented':
      return '官方文档';
    case 'source':
      return '官方源码';
    case 'secondary':
      return '待复核';
    case 'unverified':
      return '待验证';
    case 'absent':
      return '无此能力';
  }
}

// 描述里实际声明了哪些面（每个都必须有证据）。
export function surfacesOf(a: AgentAdapter): Surface[] {
  const out: Surface[] = ['detect', 'skills', 'link'];
  if (a.mcp) out.push('mcp');
  if (a.model) out.push('model');
  if (a.instructions) out.push('instructions');
  if (a.env) out.push('env');
  if (a.homeEnv) out.push('homeEnv');
  return out;
}

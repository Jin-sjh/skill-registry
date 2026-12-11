// 技能生命周期（registry-foundation design D1、D5）：install / import / uninstall / update。
// 本文件只经 AgentContext 取路径；来源路径由入口解析为绝对路径后传入。默认只预览，apply 才写入。
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, isAbsolute } from 'node:path';
import { copyLocalSource } from '../registry/fetch/local.js';
import { extractZip } from '../registry/fetch/zip.js';
import {
  cleanStaleStaging,
  commitInstall,
  findSkillDirs,
  inspectSkill,
  planInstall,
  stagingDir,
} from '../registry/txn.js';
import type { Candidate, InstallPlan } from '../registry/txn.js';
import type { SourceKind } from '../registry/sources.js';
import type { AgentContext } from '../sdk/context.js';
import { registryDirOf } from './context.js';

export interface InstallOptions {
  source: string; // 本地目录或 ZIP 文件的绝对路径
  apply: boolean;
  skills?: string[]; // --skill，可重复
  all?: boolean; // --all
  tmpDir?: string; // 预览用的暂存位置，缺省为系统临时目录
  now?: Date;
}

export type InstallState = 'new' | 'exists' | 'conflict' | 'duplicate';

export interface InstallSkill {
  name: string;
  version: string;
  subpath: string;
  files: number;
  scripts: string[];
  state: InstallState;
}

export interface InstallProblem {
  subpath: string;
  reason: string;
}

interface InstallBase {
  source: string;
  kind: SourceKind;
  registry: string;
}

export type InstallResult =
  | { status: 'source-error'; source: string; reason: string }
  | (InstallBase & { status: 'invalid'; problems: InstallProblem[] })
  | (InstallBase & { status: 'need-selection'; skills: InstallSkill[]; problems: InstallProblem[] })
  | (InstallBase & { status: 'not-in-source'; missing: string[]; available: string[] })
  | (InstallBase & { status: 'conflict'; skills: InstallSkill[] })
  | (InstallBase & { status: 'preview'; skills: InstallSkill[] })
  | (InstallBase & { status: 'ok'; skills: InstallSkill[]; installed: string[] })
  | (InstallBase & { status: 'failed'; code: 'busy' | 'io'; message: string });

const STATE: Record<InstallPlan['status'], InstallState> = {
  new: 'new',
  'exists-same': 'exists',
  conflict: 'conflict',
  duplicate: 'duplicate',
};

function toSkill(plan: InstallPlan): InstallSkill {
  const c = plan.candidate;
  return { name: c.name, version: c.version, subpath: c.subpath, files: c.files, scripts: c.scripts, state: STATE[plan.status] };
}

type Fetched = { ok: true; kind: SourceKind; rootName: string } | { ok: false; reason: string };

// 把来源取到 staging（尚不存在的目录）。
function fetchSource(ctx: AgentContext, source: string, staging: string): Fetched {
  if (!isAbsolute(source)) return { ok: false, reason: `来源须为绝对路径: ${source}` };
  const st = statSync(source, { throwIfNoEntry: false });
  if (!st) return { ok: false, reason: `来源不存在: ${source}` };
  if (st.isDirectory()) {
    const r = copyLocalSource(source, staging);
    if (r.ok) return { ok: true, kind: 'local', rootName: basename(source) };
    if (r.code === 'links') return { ok: false, reason: `来源含符号链接或 junction，已拒绝: ${r.links.join(', ')}` };
    return { ok: false, reason: r.code === 'not-found' ? `来源不存在: ${source}` : `暂存目录已存在: ${staging}` };
  }
  const r = extractZip(readFileSync(source), staging, { platform: ctx.platform });
  if (r.ok) return { ok: true, kind: 'zip', rootName: basename(source, extname(source)) };
  return { ok: false, reason: `ZIP 无法安装: ${r.reason}${r.entry ? `（条目 ${r.entry}）` : ''}` };
}

export function installSkills(ctx: AgentContext, opts: InstallOptions): InstallResult {
  const registry = registryDirOf(ctx);
  const { source, apply } = opts;
  const now = opts.now ?? new Date();
  cleanStaleStaging(registry, now.getTime());

  // 预览解到系统临时目录（注册表零写入）；执行解到注册表根目录下，保证同卷改名。
  const createdRegistry = apply && !existsSync(registry);
  if (createdRegistry) mkdirSync(registry, { recursive: true });
  const staging = stagingDir(apply ? registry : (opts.tmpDir ?? tmpdir()), process.pid);
  const cleanup = (): void => {
    rmSync(staging, { recursive: true, force: true });
    // 本次新建的注册表目录在没有装入任何东西时删掉，失败的命令不留痕迹
    if (createdRegistry && existsSync(registry) && readdirSync(registry).length === 0) rmSync(registry, { recursive: true });
  };

  try {
    const fetched = fetchSource(ctx, source, staging);
    if (!fetched.ok) return { status: 'source-error', source, reason: fetched.reason };
    const base: InstallBase = { source, kind: fetched.kind, registry };

    const dirs = findSkillDirs(staging);
    if (dirs.length === 0) return { status: 'source-error', source, reason: `来源里没有找到含 SKILL.md 的目录: ${source}` };

    const candidates: Candidate[] = [];
    const problems: InstallProblem[] = [];
    for (const sub of dirs) {
      const r = inspectSkill(staging, sub, { rootName: fetched.rootName, platform: ctx.platform });
      if (r.ok) candidates.push(r.candidate);
      else problems.push({ subpath: r.subpath, reason: r.reason });
    }

    const wanted = opts.skills ?? [];
    let chosen = candidates;
    if (wanted.length > 0) {
      const available = candidates.map((c) => c.name);
      const missing = wanted.filter((n) => !available.includes(n));
      if (missing.length > 0) return { ...base, status: 'not-in-source', missing, available };
      chosen = candidates.filter((c) => wanted.includes(c.name));
    } else if (dirs.length > 1 && !opts.all) {
      return { ...base, status: 'need-selection', skills: planInstall(registry, candidates).map(toSkill), problems };
    } else if (problems.length > 0) {
      // 没有点名时，来源里任何一个技能不合法都不安装
      return { ...base, status: 'invalid', problems };
    }

    const plans = planInstall(registry, chosen);
    const skills = plans.map(toSkill);
    if (!apply) return { ...base, status: 'preview', skills };
    if (skills.some((s) => s.state === 'conflict' || s.state === 'duplicate')) return { ...base, status: 'conflict', skills };

    const committed = commitInstall(registry, plans, {
      source: { kind: fetched.kind, location: source },
      now: now.toISOString(),
    });
    if (!committed.ok) return { ...base, status: 'failed', code: committed.code, message: committed.message };
    return { ...base, status: 'ok', skills, installed: committed.installed };
  } finally {
    cleanup();
  }
}

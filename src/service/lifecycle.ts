// 技能生命周期（registry-foundation design D1、D5）：install / import / uninstall / update。
// 本文件只经 AgentContext 取路径；来源路径由入口解析为绝对路径后传入。默认只预览，apply 才写入。
import { pruneBackups } from '../backups/retention.js';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path';
import { backupView } from '../linking/backup.js';
import { realFs } from '../linking/fs-ops.js';
import type { FsOps } from '../linking/fs-ops.js';
import { q } from '../lock.js';
import { archiveRoot, downloadArchive, githubArchiveUrl, parseRemoteSource } from '../registry/fetch/github.js';
import { copyLocalSource } from '../registry/fetch/local.js';
import { hashTree } from '../registry/hash.js';
import { listSkills } from '../registry.js';
import { extractZip } from '../registry/fetch/zip.js';
import {
  cleanStaleStaging,
  removeStaging,
  commitInstall,
  findSkillDirs,
  inspectSkill,
  planInstall,
  stagingDir,
} from '../registry/txn.js';
import type { Candidate, InstallPlan } from '../registry/txn.js';
import { readSources, serializeSourceRecord, updateSources } from '../registry/sources.js';
import type { SourceKind, SourceRecord } from '../registry/sources.js';
import type { AgentContext } from '../sdk/context.js';
import { registryDirOf } from './context.js';
import { sharedAgents } from './shared-agents.js';

// 远程来源的下载方式：由调用方注入，测试指向本机服务。
export interface NetOptions {
  fetch?: typeof fetch; // 缺省用全局 fetch
  githubApi?: string; // 缺省 https://api.github.com
}

export interface InstallOptions extends NetOptions {
  // 本地目录或 ZIP 文件的绝对路径；github:owner/repo[/子路径][@ref]；https://github.com/owner/repo[/tree/<ref>/<子路径>]；ZIP 的 http(s) 地址
  source: string;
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
  | (InstallBase & { status: 'ok'; skills: InstallSkill[]; installed: string[]; recorded: string[] })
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

// 取来源的结果。root：子路径相对的目录（本地与 ZIP 是暂存目录，GitHub 是压缩包里的仓库根）；prefix：只在这个子路径下找技能。
type Fetched =
  | { ok: true; kind: SourceKind; location: string; ref?: string; root: string; prefix: string; rootName: string }
  | { ok: false; reason: string };

// 把来源取到 staging（尚不存在的目录）。
type Fetcher = (staging: string) => Fetched;

function localFetcher(ctx: AgentContext, source: string): Fetcher {
  return (staging) => {
    if (!isAbsolute(source)) return { ok: false, reason: `来源须为绝对路径: ${source}` };
    const st = statSync(source, { throwIfNoEntry: false });
    if (!st) return { ok: false, reason: `来源不存在: ${source}` };
    if (st.isDirectory()) {
      const r = copyLocalSource(source, staging);
      if (r.ok) return { ok: true, kind: 'local', location: source, root: staging, prefix: '', rootName: basename(source) };
      if (r.code === 'links') return { ok: false, reason: `来源含符号链接或 junction，已拒绝: ${r.links.join(', ')}` };
      return { ok: false, reason: r.code === 'not-found' ? `来源不存在: ${source}` : `暂存目录已存在: ${staging}` };
    }
    const r = extractZip(readFileSync(source), staging, { platform: ctx.platform });
    if (r.ok) return { ok: true, kind: 'zip', location: source, root: staging, prefix: '', rootName: basename(source, extname(source)) };
    return { ok: false, reason: `ZIP 无法安装: ${r.reason}${r.entry ? `（条目 ${r.entry}）` : ''}` };
  };
}

type Remote = Exclude<NonNullable<ReturnType<typeof parseRemoteSource>>, { kind: 'invalid' }>;

// 已下载的压缩包：GitHub 的仓库包去掉唯一的顶层目录后再取子路径；ZIP 地址与本地 ZIP 文件同样处理。
function archiveFetcher(ctx: AgentContext, data: Uint8Array, remote: Remote): Fetcher {
  return (staging) => {
    const r = extractZip(data, staging, { platform: ctx.platform });
    if (!r.ok) return { ok: false, reason: `ZIP 无法安装: ${r.reason}${r.entry ? `（条目 ${r.entry}）` : ''}` };
    if (remote.kind === 'zip-url') {
      const name = basename(remote.url.replace(/[?#].*$/, ''));
      return { ok: true, kind: 'zip', location: remote.url, root: staging, prefix: '', rootName: basename(name, extname(name)) };
    }
    const root = archiveRoot(staging);
    const at = remote.subpath ? join(root, ...remote.subpath.split('/')) : root;
    if (!statSync(at, { throwIfNoEntry: false })?.isDirectory()) {
      return { ok: false, reason: `来源不可达：仓库 ${remote.owner}/${remote.repo} 里没有子路径 ${remote.subpath}` };
    }
    const fetched: Fetched = {
      ok: true,
      kind: 'github',
      location: `${remote.owner}/${remote.repo}`,
      root,
      prefix: remote.subpath,
      rootName: remote.repo,
    };
    if (remote.ref !== undefined) fetched.ref = remote.ref;
    return fetched;
  };
}

type Downloaded = { ok: true; fetcher: Fetcher } | { ok: false; reason: string };

// 远程来源先下载到内存（异步），之后的解压、校验、换入都是同步的。
async function downloadData(remote: Remote, net: NetOptions): Promise<{ ok: true; data: Uint8Array } | { ok: false; reason: string }> {
  const url = remote.kind === 'github' ? githubArchiveUrl(remote, net.githubApi) : remote.url;
  const dl = await downloadArchive(url, { fetch: net.fetch ?? globalThis.fetch });
  return dl.ok ? { ok: true, data: dl.data } : { ok: false, reason: dl.reason };
}

async function downloadRemote(ctx: AgentContext, remote: Remote, net: NetOptions): Promise<Downloaded> {
  const dl = await downloadData(remote, net);
  if (!dl.ok) return { ok: false, reason: dl.reason };
  return { ok: true, fetcher: archiveFetcher(ctx, dl.data, remote) };
}

export async function installSkills(ctx: AgentContext, opts: InstallOptions): Promise<InstallResult> {
  const remote = parseRemoteSource(opts.source);
  if (!remote) return installWith(ctx, opts, localFetcher(ctx, opts.source));
  if (remote.kind === 'invalid') return { status: 'source-error', source: opts.source, reason: remote.reason };
  const dl = await downloadRemote(ctx, remote, opts);
  if (!dl.ok) return { status: 'source-error', source: opts.source, reason: dl.reason };
  return installWith(ctx, opts, dl.fetcher);
}

function installWith(ctx: AgentContext, opts: InstallOptions, fetchInto: Fetcher): InstallResult {
  const registry = registryDirOf(ctx);
  const { source, apply } = opts;
  const now = opts.now ?? new Date();
  if (apply) cleanStaleStaging(registry, now.getTime()); // 预览不清理（D1 零写入）

  // 预览解到系统临时目录（注册表零写入）；执行解到注册表根目录下，保证同卷改名。
  const createdRegistry = apply && !existsSync(registry);
  if (createdRegistry) mkdirSync(registry, { recursive: true });
  const staging = stagingDir(apply ? registry : (opts.tmpDir ?? tmpdir()), process.pid);
  const cleanup = (): void => {
    removeStaging(staging); // 尽力而为：删不掉时不影响结果
    // 本次新建的注册表目录在没有装入任何东西时删掉，失败的命令不留痕迹
    if (createdRegistry && existsSync(registry) && readdirSync(registry).length === 0) rmSync(registry, { recursive: true });
  };

  try {
    const fetched = fetchInto(staging);
    if (!fetched.ok) return { status: 'source-error', source, reason: fetched.reason };
    const base: InstallBase = { source, kind: fetched.kind, registry };

    const searchRoot = fetched.prefix ? join(fetched.root, ...fetched.prefix.split('/')) : fetched.root;
    const dirs = findSkillDirs(searchRoot).map((rel) => [fetched.prefix, rel].filter(Boolean).join('/'));
    if (dirs.length === 0) return { status: 'source-error', source, reason: `来源里没有找到含 SKILL.md 的目录: ${source}` };

    const candidates: Candidate[] = [];
    const problems: InstallProblem[] = [];
    for (const sub of dirs) {
      const r = inspectSkill(fetched.root, sub, { rootName: fetched.rootName, platform: ctx.platform });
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
      source: { kind: fetched.kind, location: fetched.location, ref: fetched.ref },
      now: now.toISOString(),
    });
    if (!committed.ok) return { ...base, status: 'failed', code: committed.code, message: committed.message };
    return { ...base, status: 'ok', skills, installed: committed.installed, recorded: committed.recorded };
  } finally {
    cleanup();
  }
}

// ---- uninstall（design D7）----

export interface UninstallOptions {
  target: string; // <名> 或 <名>@<版本>
  apply: boolean;
  force?: boolean; // 被订阅时仍然执行
  now?: Date;
}

export interface UninstallSubscriber {
  agent?: string; // 全局场景所属的 Agent；项目场景没有
  scope: 'global' | 'project';
  scene: string;
  configFile: string;
  implicit: boolean; // 场景的订阅列表为空、宽松模式下选中全部技能
}

export interface UninstallViewEntry {
  agent: string;
  scope: 'global' | 'project';
  viewDir: string;
  path: string;
}

interface UninstallPlan {
  name: string;
  version: string;
  dir: string; // 注册表扫描得到的实际目录
  registry: string;
  backup: string; // 卸载备份目录（预览时是按当前时间算出的位置）
  hasSource: boolean;
  subscribers: UninstallSubscriber[];
  links: UninstallViewEntry[]; // 指向该版本目录的视图链接，执行时删除
  copies: UninstallViewEntry[]; // 视图里的同名副本，不动
}

export type UninstallResult =
  | { status: 'not-found'; name: string; version?: string; versions: string[]; registry: string }
  | { status: 'need-version'; name: string; versions: string[] }
  | { status: 'ambiguous'; name: string; version: string; dirs: string[] }
  | (UninstallPlan & { status: 'preview' })
  | (UninstallPlan & { status: 'subscribed' })
  | (UninstallPlan & { status: 'ok'; viewBackups: string[]; warnings: string[] })
  | (UninstallPlan & { status: 'failed'; code: 'busy' | 'io'; message: string });

function realOrUndefined(p: string): string | undefined {
  try {
    return realpathSync(p);
  } catch {
    return undefined;
  }
}

// 视图里的同名条目与该版本目录的关系：link（整目录链接，或目录内全是指向该版本的链接）、copy（含标记文件的真实目录）。
function viewEntryKind(entry: string, versionDir: string, marker: string): 'link' | 'copy' | undefined {
  let st;
  try {
    st = lstatSync(entry);
  } catch {
    return undefined;
  }
  const real = realOrUndefined(versionDir) ?? versionDir;
  if (st.isSymbolicLink()) return realOrUndefined(entry) === real ? 'link' : undefined;
  if (!st.isDirectory()) return undefined;
  const children = readdirSync(entry);
  const linked = children.filter((c) => lstatSync(join(entry, c)).isSymbolicLink());
  if (children.length > 0 && linked.length === children.length) {
    const inside = linked.every((c) => {
      const t = realOrUndefined(join(entry, c));
      return t !== undefined && (t === real || t.startsWith(real + sep));
    });
    return inside ? 'link' : undefined;
  }
  return existsSync(join(entry, marker)) ? 'copy' : undefined;
}

// 目录为空时删除，返回是否删除了
export function removeIfEmpty(dir: string): boolean {
  if (!existsSync(dir) || readdirSync(dir).length > 0) return false;
  rmSync(dir, { recursive: true });
  return true;
}

export function uninstallSkill(ctx: AgentContext, opts: UninstallOptions, deps: { fs?: FsOps } = {}): UninstallResult {
  const fs = deps.fs ?? realFs;
  const now = opts.now ?? new Date();
  const at = opts.target.lastIndexOf('@');
  const name = at > 0 ? opts.target.slice(0, at) : opts.target;
  const wanted = at > 0 ? opts.target.slice(at + 1) : undefined;

  const shared = sharedAgents(ctx);
  const registry = shared.registry;
  const all = shared.skills.filter((s) => s.name === name);
  const versions = [...new Set(all.map((s) => s.version))];
  const matches = wanted === undefined ? all : all.filter((s) => s.version === wanted);
  if (matches.length === 0) return { status: 'not-found', name, version: wanted, versions, registry };
  if (wanted === undefined && versions.length > 1) return { status: 'need-version', name, versions };
  const version = matches[0].version;
  if (matches.length > 1) return { status: 'ambiguous', name, version, dirs: matches.map((s) => s.dir) };
  const dir = matches[0].dir;

  const selects = (skills: Array<{ name: string; version: string }>): boolean =>
    skills.some((s) => s.name === name && s.version === version);
  const subscribers: UninstallSubscriber[] = [];
  const links: UninstallViewEntry[] = [];
  const copies: UninstallViewEntry[] = [];
  const seenViews = new Set<string>();
  for (const agent of shared.agents) {
    for (const scene of agent.scenes) {
      if (!selects(scene.skills)) continue;
      subscribers.push({
        agent: agent.name,
        scope: 'global',
        scene: scene.scene,
        configFile: agent.configFile,
        implicit: scene.subscriptions.length === 0,
      });
    }
    const views: Array<['global' | 'project', string | undefined]> = [
      ['global', agent.viewDir],
      ['project', agent.projectViewDir],
    ];
    for (const [scope, viewDir] of views) {
      if (!viewDir || seenViews.has(viewDir)) continue;
      seenViews.add(viewDir);
      const path = join(viewDir, name);
      const kind = viewEntryKind(path, dir, agent.marker);
      if (kind) (kind === 'link' ? links : copies).push({ agent: agent.name, scope, viewDir, path });
    }
  }
  for (const scene of shared.project?.scenes ?? []) {
    if (!selects(scene.skills)) continue;
    subscribers.push({
      scope: 'project',
      scene: scene.scene,
      configFile: shared.project!.configFile,
      implicit: scene.subscriptions.length === 0,
    });
  }

  const record = readSources(registry).find((r) => r.name === name && r.version === version);
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const backupRoot = join(registry, '.backups', 'uninstall');
  const backup = join(backupRoot, `${name}@${version}.${stamp}`);
  const plan: UninstallPlan = { name, version, dir, registry, backup, hasSource: Boolean(record), subscribers, links, copies };
  if (!opts.apply) return { ...plan, status: 'preview' };
  if (subscribers.length > 0 && !opts.force) return { ...plan, status: 'subscribed' };

  // 1. 版本目录改名移入备份（同卷改名，不复制）。失败时撤掉刚建的备份目录，其余都还没动。
  const content = join(backup, 'content');
  const undoBackupDirs = (): void => {
    rmSync(backup, { recursive: true, force: true });
    if (removeIfEmpty(backupRoot)) removeIfEmpty(dirname(backupRoot));
  };
  try {
    mkdirSync(backup, { recursive: true });
    fs.rename(dir, content);
  } catch (e) {
    undoBackupDirs();
    const code = (e as NodeJS.ErrnoException).code;
    const message = e instanceof Error ? e.message : String(e);
    if (code === 'EPERM' || code === 'EBUSY') {
      return { ...plan, status: 'failed', code: 'busy', message: `目录被占用，无法移动 ${dir}。请关闭占用它的程序后重试。（${message}）` };
    }
    return { ...plan, status: 'failed', code: 'io', message };
  }

  // 2. 备份的元数据与来源记录；索引里删掉这一条。失败时把目录移回。
  try {
    writeBackupMeta(backup, registry, name, version, dir, now);
    if (record) {
      writeFileSync(join(backup, 'source.toml'), serializeSourceRecord(record));
      updateSources(registry, (current) => current.filter((r) => !(r.name === name && r.version === version)));
    }
  } catch (e) {
    fs.rename(content, dir);
    undoBackupDirs();
    return { ...plan, status: 'failed', code: 'io', message: e instanceof Error ? e.message : String(e) };
  }

  // 3. 视图：先备份含链接的视图，再只删链接本身。这一步出错不回滚（版本已在备份里，可用 restore 取回），记为警告。
  const viewBackups: string[] = [];
  const warnings: string[] = [];
  for (const viewDir of new Set(links.map((l) => l.viewDir))) {
    try {
      const bak = backupView(viewDir);
      if (bak) viewBackups.push(bak);
      for (const l of links.filter((x) => x.viewDir === viewDir)) fs.rm(l.path);
    } catch (e) {
      warnings.push(`视图 ${viewDir} 里的链接未能清理: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  removeIfEmpty(dirname(dir));
  pruneBackups(ctx, { protect: [backup, ...viewBackups] });
  return { ...plan, status: 'ok', viewBackups, warnings };
}

// ---- update（design D6）----

export interface UpdateOptions extends NetOptions {
  name?: string; // 只检查或更新这个技能；执行时必须给
  apply: boolean;
  tmpDir?: string;
  now?: Date;
}

// changed：同版本内容变化；new-version：来源是一个还没装过的版本；zip：ZIP 来源不支持检查；no-source：没有来源记录或是导入的
export type UpdateState = 'changed' | 'new-version' | 'unchanged' | 'unreachable' | 'no-source' | 'zip';

export interface UpdateEntry {
  name: string;
  version: string; // 已装版本（每个来源取最新安装的一条）
  state: UpdateState;
  kind?: SourceKind;
  location?: string;
  ref?: string;
  subpath?: string;
  newVersion?: string; // new-version 时来源里的版本
  reason?: string; // unreachable 的原因
  scripts?: string[]; // changed / new-version 时来源里的可执行脚本
}

export interface UpdateApplied {
  name: string;
  version: string; // 入库或被替换的版本
  action: 'installed-new' | 'replaced';
  backup?: string; // replaced 时旧内容的备份目录
}

export type UpdateResult =
  | { status: 'need-name' }
  | { status: 'not-found'; name: string; registry: string }
  | { status: 'checked'; registry: string; entries: UpdateEntry[] }
  | { status: 'ok'; registry: string; entries: UpdateEntry[]; applied: UpdateApplied[] }
  | { status: 'failed'; registry: string; entries: UpdateEntry[]; applied: UpdateApplied[]; code: 'busy' | 'io'; message: string };

const groupKey = (r: SourceRecord): string => JSON.stringify([r.kind, r.location, r.ref ?? null, r.subpath]);

export function writeBackupMeta(backup: string, registry: string, name: string, version: string, dir: string, now: Date): void {
  const rel = relative(registry, dir).split(sep).join('/');
  writeFileSync(
    join(backup, 'backup.toml'),
    ['schema = "1"', `name = ${q(name)}`, `version = ${q(version)}`, `dir = ${q(rel)}`, `created_at = ${q(now.toISOString())}`, ''].join('\n'),
  );
}

export function ioFailure(e: unknown, what: string): { code: 'busy' | 'io'; message: string } {
  const code = (e as NodeJS.ErrnoException).code;
  const message = e instanceof Error ? e.message : String(e);
  if (code === 'EPERM' || code === 'EBUSY') {
    return { code: 'busy', message: `目录被占用，无法移动 ${what}。请关闭占用它的程序后重试。（${message}）` };
  }
  return { code: 'io', message };
}

export async function updateSkills(ctx: AgentContext, opts: UpdateOptions, deps: { fs?: FsOps } = {}): Promise<UpdateResult> {
  const fs = deps.fs ?? realFs;
  const now = opts.now ?? new Date();
  if (opts.apply && !opts.name) return { status: 'need-name' };
  const registry = registryDirOf(ctx);
  const installed = listSkills(registry).filter((s) => !opts.name || s.name === opts.name);
  if (opts.name && installed.length === 0) return { status: 'not-found', name: opts.name, registry };
  const records = readSources(registry); // 索引损坏时抛 REGISTRY_INDEX_CORRUPT
  if (opts.apply) cleanStaleStaging(registry, now.getTime()); // 只检查时不清理（D1 零写入）

  const entries: UpdateEntry[] = [];
  const groups = new Map<string, SourceRecord>(); // 每个来源取 installed_at 最新的一条
  for (const skill of installed) {
    const rec = records.find((r) => r.name === skill.name && r.version === skill.version);
    if (!rec || rec.kind === 'import') {
      entries.push({ name: skill.name, version: skill.version, state: 'no-source', kind: rec?.kind });
    } else if (rec.kind === 'zip') {
      entries.push({ name: skill.name, version: skill.version, state: 'zip', kind: 'zip', location: rec.location });
    } else {
      const key = groupKey(rec);
      const prev = groups.get(key);
      if (!prev || rec.installedAt > prev.installedAt) groups.set(key, rec);
    }
  }

  // 下载（异步）。同一个仓库与 ref 只下载一次。
  const fetchers = new Map<string, Fetcher | { reason: string }>();
  const downloads = new Map<string, ReturnType<typeof downloadData>>();
  for (const [key, rec] of groups) {
    if (rec.kind === 'local') {
      fetchers.set(key, localFetcher(ctx, rec.location));
      continue;
    }
    const [owner = '', repo = ''] = rec.location.split('/');
    const remote: Remote = { kind: 'github', owner, repo, subpath: rec.subpath };
    if (rec.ref !== undefined) remote.ref = rec.ref;
    const url = githubArchiveUrl(remote, opts.githubApi);
    let dl = downloads.get(url);
    if (!dl) {
      dl = downloadData(remote, opts);
      downloads.set(url, dl);
    }
    const got = await dl;
    fetchers.set(key, got.ok ? archiveFetcher(ctx, got.data, remote) : { reason: got.reason });
  }

  // 解压、比较、（执行时）换入：全部同步。
  const stagings: string[] = [];
  const applied: UpdateApplied[] = [];
  try {
    for (const [key, rec] of groups) {
      const entry: UpdateEntry = {
        name: rec.name,
        version: rec.version,
        state: 'unchanged',
        kind: rec.kind,
        location: rec.location,
        subpath: rec.subpath,
      };
      if (rec.ref !== undefined) entry.ref = rec.ref;
      entries.push(entry);
      const unreachable = (reason: string): void => {
        entry.state = 'unreachable';
        entry.reason = reason.replace(/^来源不可达[：:]?\s*/, '');
      };

      const fetcher = fetchers.get(key)!;
      if (typeof fetcher !== 'function') {
        unreachable(fetcher.reason);
        continue;
      }
      const staging = stagingDir(opts.apply ? registry : (opts.tmpDir ?? tmpdir()), process.pid);
      stagings.push(staging);
      const fetched = fetcher(staging);
      if (!fetched.ok) {
        unreachable(fetched.reason);
        continue;
      }
      const skillDir = rec.subpath ? join(fetched.root, ...rec.subpath.split('/')) : fetched.root;
      if (!existsSync(join(skillDir, 'SKILL.md'))) {
        unreachable(`来源里没有 ${rec.subpath || '(根目录)'}/SKILL.md`);
        continue;
      }
      const inspected = inspectSkill(fetched.root, rec.subpath, { rootName: rec.name, platform: ctx.platform });
      if (!inspected.ok) {
        unreachable(`来源里的技能未通过校验: ${inspected.reason}`);
        continue;
      }
      const candidate = inspected.candidate;
      if (candidate.name !== rec.name) {
        unreachable(`来源里的技能名已变为 ${candidate.name}，请重新 install`);
        continue;
      }

      const sameVersion = listSkills(registry).find((s) => s.name === rec.name && s.version === candidate.version);
      if (!sameVersion) {
        entry.state = 'new-version';
        entry.newVersion = candidate.version;
        entry.scripts = candidate.scripts;
        if (!opts.apply) continue;
        const plan = planInstall(registry, [candidate]);
        if (plan[0].status === 'exists-same') {
          entry.state = 'unchanged'; // 目标目录里已经是这份内容
          delete entry.newVersion;
          delete entry.scripts;
          continue;
        }
        if (plan[0].status !== 'new') {
          // 目录名是新版本号、内容却不同（常见于 SKILL.md 版本与目录名不一致）：不覆盖
          const message = `注册表里已有目录 ${plan[0].target}，内容与来源的 ${rec.name}@${candidate.version} 不同，未更新。先运行 skills doctor 检查版本目录。`;
          return { status: 'failed', registry, entries, applied, code: 'io', message };
        }
        const committed = commitInstall(registry, plan, {
          source: { kind: rec.kind, location: rec.location, ref: rec.ref },
          now: now.toISOString(),
          fs,
        });
        if (!committed.ok) return { status: 'failed', registry, entries, applied, code: committed.code, message: committed.message };
        applied.push({ name: rec.name, version: candidate.version, action: 'installed-new' });
        continue;
      }

      const current = hashTree(sameVersion.dir);
      if (current.ok && current.hash === candidate.hash) continue; // 无变化
      entry.state = 'changed';
      entry.version = candidate.version;
      entry.scripts = candidate.scripts;
      if (!opts.apply) continue;

      // 同版本替换：旧目录移入更新备份 → 新目录换入 → 更新索引；后两步失败时把旧目录移回。
      const dir = sameVersion.dir;
      const stamp = now.toISOString().replace(/[:.]/g, '-');
      const backupRoot = join(registry, '.backups', 'update');
      const backup = join(backupRoot, `${rec.name}@${candidate.version}.${stamp}`);
      const content = join(backup, 'content');
      const oldRecord = records.find((r) => r.name === rec.name && r.version === candidate.version);
      const undoBackupDirs = (): void => {
        rmSync(backup, { recursive: true, force: true });
        if (removeIfEmpty(backupRoot)) removeIfEmpty(dirname(backupRoot));
      };
      try {
        mkdirSync(backup, { recursive: true });
        fs.rename(dir, content);
      } catch (e) {
        undoBackupDirs();
        return { status: 'failed', registry, entries, applied, ...ioFailure(e, dir) };
      }
      let placed = false;
      try {
        writeBackupMeta(backup, registry, rec.name, candidate.version, dir, now);
        if (oldRecord) writeFileSync(join(backup, 'source.toml'), serializeSourceRecord(oldRecord));
        fs.rename(candidate.dir, dir);
        placed = true;
        const next: SourceRecord = {
          name: rec.name,
          version: candidate.version,
          kind: rec.kind,
          location: rec.location,
          subpath: rec.subpath,
          hash: candidate.hash,
          installedAt: now.toISOString(),
        };
        if (rec.ref !== undefined) next.ref = rec.ref;
        updateSources(registry, (cur) => [...cur.filter((r) => !(r.name === next.name && r.version === next.version)), next]);
      } catch (e) {
        if (placed) fs.rm(dir);
        fs.rename(content, dir);
        undoBackupDirs();
        return { status: 'failed', registry, entries, applied, ...ioFailure(e, dir) };
      }
      applied.push({ name: rec.name, version: candidate.version, action: 'replaced', backup });
    }
  } finally {
    for (const s of stagings) removeStaging(s); // 尽力而为：删不掉时不影响结果
  }
  entries.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
  if (opts.apply && applied.length) pruneBackups(ctx, { protect: applied.map((a) => a.backup) });
  return opts.apply ? { status: 'ok', registry, entries, applied } : { status: 'checked', registry, entries };
}

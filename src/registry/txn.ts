// 注册表写入事务（registry-foundation design D5）：来源先取到暂存目录，在其中查找与校验技能，再逐个改名换入，最后写来源索引。
// 任一步失败就撤回本次已换入的版本目录，索引不写。改名因目录被占用失败（EPERM / EBUSY）时整体中止，不改为复制。
// 暂存目录由调用方决定放在哪：预览放系统临时目录（注册表零写入），执行放注册表根目录下（同卷改名）。
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { realFs } from '../linking/fs-ops.js';
import type { FsOps } from '../linking/fs-ops.js';
import { SdkError } from '../sdk/errors.js';
import { listSkills } from '../registry.js';
import { parseFrontmatter } from '../yaml.js';
import { hashTree, walkTree } from './hash.js';
import { readSources, updateSources } from './sources.js';
import type { SourceRecord } from './sources.js';

const STAGING_NAME = /^\.tmp-install-\d+-\d+$/;
const STALE_MS = 60 * 60 * 1000;
const NAME_OK = /^[A-Za-z0-9._-]+$/;
const VERSION_OK = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const SCRIPT_EXT = /\.(sh|ps1|py|js|mjs|cmd|bat)$/i;

let seq = 0;

// 新的暂存目录路径（不创建）：<base>/.tmp-install-<pid>-<seq>
export function stagingDir(base: string, pid: number): string {
  seq += 1;
  return join(base, `.tmp-install-${pid}-${seq}`);
}

// 命令结束时删除本次的暂存目录：尽力而为。Windows 上杀毒软件、索引服务可能正打开其中的文件（EPERM/EBUSY），
// 这时短暂重试；仍删不掉就留下，由下一次命令的残留清理收走，不能让清理失败盖过命令本身的结果。返回是否已删除。
export function removeStaging(dir: string): boolean {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    return true;
  } catch {
    return false;
  }
}

// 清理注册表下早于 1 小时的暂存残留；较新的可能属于另一个正在运行的进程，不动。返回被清理的名字。
export function cleanStaleStaging(registryDir: string, nowMs: number): string[] {
  if (!existsSync(registryDir)) return [];
  const removed: string[] = [];
  for (const name of readdirSync(registryDir)) {
    if (!STAGING_NAME.test(name)) continue;
    const dir = join(registryDir, name);
    try {
      if (nowMs - statSync(dir).mtimeMs <= STALE_MS) continue;
      rmSync(dir, { recursive: true, force: true });
      removed.push(name);
    } catch {
      // 正被占用或已被别的进程清掉：留给下一次
    }
  }
  return removed;
}

// 在 root 下找技能目录：含 SKILL.md 的目录；找到后不再进入它的子目录。返回相对路径（/ 分隔，根目录为 ""），按码位排序。
export function findSkillDirs(root: string): string[] {
  const out: string[] = [];
  const walk = (abs: string, rel: string): void => {
    if (existsSync(join(abs, 'SKILL.md'))) {
      out.push(rel);
      return;
    }
    for (const name of readdirSync(abs).sort()) {
      if (name === '.git') continue;
      const child = join(abs, name);
      const st = statSync(child, { throwIfNoEntry: false });
      if (st?.isDirectory()) walk(child, rel ? `${rel}/${name}` : name);
    }
  };
  walk(root, '');
  return out;
}

export interface Candidate {
  name: string;
  version: string;
  dir: string; // 暂存目录里的技能目录（绝对路径）
  subpath: string; // 相对来源根的路径，根目录为 ""
  hash: string; // hashTree
  files: number;
  scripts: string[]; // 可执行脚本的相对路径（相对技能目录）
}

export type Inspect = { ok: true; candidate: Candidate } | { ok: false; subpath: string; reason: string };

// 校验一个技能目录。rootName：技能就在来源根目录、frontmatter 又没有 name 时使用的名字（例如本地来源目录的名字）。
// platform 缺省取当前平台：Windows 上文件没有可执行位，只按扩展名判断脚本。
export function inspectSkill(
  root: string,
  subpath: string,
  opts: { rootName?: string; platform?: NodeJS.Platform } = {},
): Inspect {
  const platform = opts.platform ?? process.platform;
  const dir = subpath ? join(root, ...subpath.split('/')) : root;
  const fail = (reason: string): Inspect => ({ ok: false, subpath, reason });
  const text = readFileSync(join(dir, 'SKILL.md'), 'utf8');
  if (!/^---\s*\r?\n[\s\S]*?\r?\n---/.test(text)) return fail('SKILL.md 没有可解析的 frontmatter');
  const fm = parseFrontmatter(text);

  const fallback = subpath ? basename(dir) : opts.rootName;
  const rawName = fm.name === undefined || fm.name === true ? fallback : String(fm.name);
  if (!rawName) return fail('frontmatter 没有 name，且无法从目录名推断');
  if (!NAME_OK.test(rawName) || rawName.startsWith('.') || rawName.endsWith('.')) {
    return fail(`技能名不合法: ${rawName}（只允许字母、数字、. _ -，且不能以点开头或结尾）`);
  }
  const version = fm.version === undefined || fm.version === true ? '0.0.0' : String(fm.version);
  if (!VERSION_OK.test(version)) return fail(`版本不合法: ${version}（须为 数字.数字.数字，可带 - 后缀）`);

  const tree = hashTree(dir);
  if (!tree.ok) return fail(`含符号链接或 junction: ${tree.links.join(', ')}`);
  const { files } = walkTree(dir);
  const scripts = files.filter((rel) => {
    if (SCRIPT_EXT.test(rel)) return true;
    return platform !== 'win32' && (statSync(join(dir, ...rel.split('/'))).mode & 0o111) !== 0;
  });
  return { ok: true, candidate: { name: rawName, version, dir, subpath, hash: tree.hash, files: files.length, scripts } };
}

export type PlanStatus = 'new' | 'exists-same' | 'conflict' | 'duplicate';

export interface InstallPlan {
  candidate: Candidate;
  target: string; // <registry>/<name>/<version>
  status: PlanStatus;
  existingDir?: string; // exists-same / conflict 时已装版本的实际目录
}

// 对照注册表决定每个技能的去向。只读。
export function planInstall(registryDir: string, candidates: Candidate[]): InstallPlan[] {
  const installed = listSkills(registryDir);
  const seen = new Set<string>();
  return candidates.map((candidate) => {
    const key = `${candidate.name}@${candidate.version}`;
    const target = join(registryDir, candidate.name, candidate.version);
    if (seen.has(key)) return { candidate, target, status: 'duplicate' };
    seen.add(key);
    const existing = installed.find((s) => s.name === candidate.name && s.version === candidate.version);
    const existingDir = existing?.dir ?? (existsSync(target) ? target : undefined);
    if (!existingDir) return { candidate, target, status: 'new' };
    const tree = hashTree(existingDir);
    const same = tree.ok && tree.hash === candidate.hash;
    return { candidate, target, status: same ? 'exists-same' : 'conflict', existingDir };
  });
}

export type CommitResult =
  | { ok: true; installed: string[]; recorded: string[] } // recorded：内容相同、只补写或改写了来源记录的版本
  | { ok: false; code: 'busy' | 'io'; message: string; path?: string };

export interface CommitOptions {
  source: Pick<SourceRecord, 'kind' | 'location' | 'ref'>;
  now: string; // ISO 时间，写入 installed_at
  fs?: FsOps;
  writeIndex?: typeof updateSources;
}

// 把状态为 new 的计划换入注册表并写来源索引。失败时撤回本次换入的全部版本目录。暂存目录由调用方清理。
// 状态为 exists-same 的不换入；索引里没有它、或记录的来源（类型、位置、ref、子路径）与本次不同时，把记录改为本次来源。
export function commitInstall(registryDir: string, plans: InstallPlan[], opts: CommitOptions): CommitResult {
  const fs = opts.fs ?? realFs;
  const writeIndex = opts.writeIndex ?? updateSources;
  const todo = plans.filter((p) => p.status === 'new');
  const same = plans.filter((p) => p.status === 'exists-same');
  const sameSource = (r: SourceRecord, p: InstallPlan): boolean =>
    r.name === p.candidate.name &&
    r.version === p.candidate.version &&
    r.kind === opts.source.kind &&
    r.location === opts.source.location &&
    r.ref === opts.source.ref &&
    r.subpath === p.candidate.subpath;
  // 索引损坏时这里抛 REGISTRY_INDEX_CORRUPT（换入之前，什么都没动）
  const current = same.length > 0 ? readSources(registryDir) : [];
  const relabel = same.filter((p) => !current.some((r) => sameSource(r, p)));
  const moved: InstallPlan[] = [];
  const createdNameDirs: string[] = [];

  const rollback = (): void => {
    for (const p of moved.reverse()) fs.rm(p.target);
    for (const d of createdNameDirs.reverse()) {
      if (existsSync(d) && readdirSync(d).length === 0) fs.rm(d);
    }
  };

  for (const plan of todo) {
    const nameDir = dirname(plan.target);
    try {
      if (!existsSync(nameDir)) {
        fs.mkdir(nameDir);
        createdNameDirs.push(nameDir);
      }
      fs.rename(plan.candidate.dir, plan.target);
      moved.push(plan);
    } catch (e) {
      rollback();
      const code = (e as NodeJS.ErrnoException).code;
      const message = e instanceof Error ? e.message : String(e);
      if (code === 'EPERM' || code === 'EBUSY') {
        return {
          ok: false,
          code: 'busy',
          path: plan.target,
          message: `目录被占用，无法换入 ${plan.target}。请关闭占用它的程序后重试。（${message}）`,
        };
      }
      return { ok: false, code: 'io', path: plan.target, message };
    }
  }

  try {
    const toRecord = [...todo, ...relabel];
    if (toRecord.length > 0) {
      const keys = new Set(toRecord.map((p) => `${p.candidate.name}@${p.candidate.version}`));
      const records: SourceRecord[] = toRecord.map((p) => {
        const rec: SourceRecord = {
          name: p.candidate.name,
          version: p.candidate.version,
          kind: opts.source.kind,
          location: opts.source.location,
          subpath: p.candidate.subpath,
          hash: p.candidate.hash,
          installedAt: opts.now,
        };
        if (opts.source.ref !== undefined) rec.ref = opts.source.ref;
        return rec;
      });
      writeIndex(registryDir, (current) => [...current.filter((r) => !keys.has(`${r.name}@${r.version}`)), ...records]);
    }
  } catch (e) {
    rollback();
    if (e instanceof SdkError) throw e; // 索引损坏、写锁超时等：与 update 一样作为异常交给入口（--json 为 ok:false）
    return { ok: false, code: 'io', message: e instanceof Error ? e.message : String(e) };
  }
  return {
    ok: true,
    installed: todo.map((p) => `${p.candidate.name}@${p.candidate.version}`),
    recorded: relabel.map((p) => `${p.candidate.name}@${p.candidate.version}`),
  };
}

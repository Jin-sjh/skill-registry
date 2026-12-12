// 来源索引（registry-foundation design D2）：注册表根目录的 .skills-sources.toml，记录每个入库版本从哪来、内容哈希是多少。
// 放在注册表根而不是版本目录里：版本目录的内容会被链接进视图并计入 lock 的哈希，记录不能成为技能内容的一部分。
// 写入：O_EXCL 锁文件互斥，锁内重新读取、合并、临时文件加改名。损坏时抛错，不当作“没有记录”。
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { q } from '../lock.js';
import { SdkError } from '../sdk/errors.js';

export type SourceKind = 'github' | 'zip' | 'local' | 'import';

export interface SourceRecord {
  name: string;
  version: string;
  kind: SourceKind;
  location: string; // github：owner/repo；zip：文件路径或 URL；local：绝对路径；import：来源视图目录
  ref?: string; // 仅 github；未指定时为 "HEAD"
  subpath: string; // 来源内技能目录的相对路径，根目录为 ""
  hash: string; // hashTree 的结果
  installedAt: string; // ISO 时间
}

export const SOURCES_FILE = '.skills-sources.toml';
export const SOURCES_LOCK = '.skills-sources.lock';

const KINDS: readonly string[] = ['github', 'zip', 'local', 'import'];

function recordLines(r: SourceRecord): string[] {
  const lines = [`name = ${q(r.name)}`, `version = ${q(r.version)}`, `kind = ${q(r.kind)}`, `location = ${q(r.location)}`];
  if (r.ref !== undefined) lines.push(`ref = ${q(r.ref)}`);
  lines.push(`subpath = ${q(r.subpath)}`, `hash = ${q(r.hash)}`, `installed_at = ${q(r.installedAt)}`);
  return lines;
}

function recordFrom(raw: unknown): SourceRecord {
  const o = (raw ?? {}) as Record<string, unknown>;
  const str = (key: string): string => {
    if (typeof o[key] !== 'string') throw new Error(`记录缺少字段 ${key}`);
    return o[key] as string;
  };
  const kind = str('kind');
  if (!KINDS.includes(kind)) throw new Error(`未知的来源类型 ${kind}`);
  const rec: SourceRecord = {
    name: str('name'),
    version: str('version'),
    kind: kind as SourceKind,
    location: str('location'),
    subpath: str('subpath'),
    hash: str('hash'),
    installedAt: str('installed_at'),
  };
  if (typeof o.ref === 'string') rec.ref = o.ref;
  return rec;
}

// 单条记录的独立文件形式（卸载与更新备份里的 source.toml）。
export function serializeSourceRecord(r: SourceRecord): string {
  return ['schema = "1"', ...recordLines(r), ''].join('\n');
}

export function parseSourceRecord(text: string): SourceRecord {
  return recordFrom(parse(text));
}

function serialize(records: SourceRecord[]): string {
  const lines = ['schema = "1"', ''];
  for (const r of records) lines.push('[[skills]]', ...recordLines(r), '');
  return lines.join('\n');
}

export function readSources(registryDir: string): SourceRecord[] {
  const path = join(registryDir, SOURCES_FILE);
  if (!existsSync(path)) return [];
  try {
    const parsed = parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
    if (parsed.schema !== '1') throw new Error(`不支持的 schema ${String(parsed.schema)}`);
    const skills = parsed.skills === undefined ? [] : parsed.skills;
    if (!Array.isArray(skills)) throw new Error('skills 不是数组');
    return skills.map(recordFrom);
  } catch (e) {
    const reason = e instanceof Error ? e.message.split('\n')[0] : String(e);
    throw new SdkError('REGISTRY_INDEX_CORRUPT', `来源索引无法读取或解析: ${path}（${reason}）。请修复或删除该文件后重试。`, {
      path,
      cause: e,
    });
  }
}

export interface UpdateSourcesOptions {
  waitMs?: number; // 拿不到锁时最多等待多久，缺省 5 秒
  staleMs?: number; // 锁文件多久没动视为残留，缺省 10 分钟
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function acquire(lockPath: string, waitMs: number, staleMs: number): void {
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      closeSync(openSync(lockPath, 'wx'));
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      // Windows 上锁文件正被另一进程删除时，创建会短暂报 EPERM，按“被占用”处理
      if (code !== 'EEXIST' && code !== 'EPERM') throw e;
    }
    try {
      if (Date.now() - statSync(lockPath).mtimeMs > staleMs) {
        rmSync(lockPath, { force: true }); // 残留锁：接管
        continue;
      }
    } catch {
      continue; // 锁刚被释放，立即重试
    }
    if (Date.now() >= deadline) {
      throw new SdkError('REGISTRY_INDEX_LOCKED', `来源索引正被另一个进程写入（${lockPath}），等待超时，未写入。请稍后重试。`, {
        path: lockPath,
      });
    }
    sleepSync(25);
  }
}

// 在写锁内读取当前记录，交给 mutate，结果写回。mutate 抛错或索引损坏时不写入，锁照常释放。
export function updateSources(
  registryDir: string,
  mutate: (current: SourceRecord[]) => SourceRecord[],
  opts: UpdateSourcesOptions = {},
): void {
  mkdirSync(registryDir, { recursive: true });
  const lockPath = join(registryDir, SOURCES_LOCK);
  acquire(lockPath, opts.waitMs ?? 5000, opts.staleMs ?? 10 * 60 * 1000);
  try {
    const next = mutate(readSources(registryDir));
    const path = join(registryDir, SOURCES_FILE);
    const tempPath = `${path}.tmp.${process.pid}`;
    writeFileSync(tempPath, serialize(next));
    renameSync(tempPath, path);
  } finally {
    rmSync(lockPath, { force: true });
  }
}

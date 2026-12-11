// ZIP 安全解压（registry-foundation design D5）。来源是不可信的：先读中央目录核对全部条目名与类型，再流式解压。
// - 条目名：拒绝绝对路径、盘符、.. 段（正反斜杠都算分隔符）；Windows 上另外拒绝冒号、保留设备名、以点或空格结尾、大小写重名。
// - 符号链接条目（unix 外部属性为 S_IFLNK）一律拒绝。
// - 大小按实际解出的字节计数，不信任条目头声明的大小；超限立即中止。
// 任何失败都删除目标目录，调用方看不到半成品。
import { closeSync, existsSync, mkdirSync, openSync, rmSync, writeSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { Unzip, UnzipInflate } from 'fflate';

export interface ZipLimits {
  maxEntries: number;
  maxTotalBytes: number;
  maxFileBytes: number;
}

export const DEFAULT_ZIP_LIMITS: ZipLimits = {
  maxEntries: 5000,
  maxTotalBytes: 200 * 1024 * 1024,
  maxFileBytes: 50 * 1024 * 1024,
};

export type ZipFailure = 'path' | 'symlink' | 'limit' | 'format' | 'target';

export type ZipResult =
  | { ok: true; files: number; bytes: number }
  | { ok: false; code: ZipFailure; reason: string; entry?: string };

export interface ExtractZipOptions {
  platform: NodeJS.Platform; // 由调用方传入，决定是否启用 Windows 的文件名检查
  limits?: Partial<ZipLimits>;
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

const segmentsOf = (name: string): string[] => name.split(/[\\/]/).filter((s) => s !== '' && s !== '.');

// 条目名有问题时返回原因，否则返回 undefined。
export function entryProblem(name: string, platform: NodeJS.Platform): string | undefined {
  if (name === '' || name.includes('\0')) return '条目名为空或含空字符';
  if (/^[\\/]/.test(name)) return '绝对路径';
  if (/^[A-Za-z]:/.test(name)) return '带盘符的路径';
  const segments = segmentsOf(name);
  if (segments.length === 0) return '条目名为空';
  if (segments.includes('..')) return '含 .. 段';
  if (platform === 'win32') {
    for (const s of segments) {
      if (s.includes(':')) return '名字含冒号';
      if (RESERVED.test(s)) return `Windows 保留名 ${s}`;
      if (/[. ]$/.test(s)) return '名字以点或空格结尾';
    }
  }
  return undefined;
}

interface CentralEntry {
  name: string;
  symlink: boolean;
}

// 文件名解码：中央目录与本地文件头必须用同一套规则，否则同一个名字两处解出来不同。
// 设置了通用标志位 11（EFS）的按 UTF-8；没设置的先按严格 UTF-8（macOS 访达等工具这样写），
// 不是合法 UTF-8 时按 GBK（中文 Windows 资源管理器按系统代码页写）。
const UTF8_STRICT = new TextDecoder('utf-8', { fatal: true });
const UTF8 = new TextDecoder('utf-8');
const GBK = new TextDecoder('gbk');
function decodeLegacyName(bytes: Uint8Array): string {
  try {
    return UTF8_STRICT.decode(bytes);
  } catch {
    return GBK.decode(bytes);
  }
}
function decodeName(bytes: Uint8Array, efs: boolean): string {
  return efs ? UTF8.decode(bytes) : decodeLegacyName(bytes);
}

// 读中央目录。不支持 ZIP64（下载上限 200 MB、条目上限 5000，用不到）。
function readCentralDirectory(data: Uint8Array): CentralEntry[] | string {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return '不是有效的 ZIP 文件（找不到目录结尾）';
  const count = view.getUint16(eocd + 10, true);
  const size = view.getUint32(eocd + 12, true);
  const offset = view.getUint32(eocd + 16, true);
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) return '不支持 ZIP64 格式';
  if (offset + size > eocd) return 'ZIP 目录范围无效';
  const entries: CentralEntry[] = [];
  let p = offset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > data.length || view.getUint32(p, true) !== 0x02014b50) return 'ZIP 目录条目损坏';
    const madeBy = view.getUint16(p + 4, true) >>> 8;
    const efs = (view.getUint16(p + 8, true) & 0x0800) !== 0;
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const external = view.getUint32(p + 38, true);
    if (p + 46 + nameLen > data.length) return 'ZIP 目录条目损坏';
    const name = decodeName(data.subarray(p + 46, p + 46 + nameLen), efs);
    const symlink = madeBy === 3 && ((external >>> 16) & 0o170000) === 0o120000;
    entries.push({ name, symlink });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

class Abort extends Error {
  constructor(
    readonly code: ZipFailure,
    reason: string,
    readonly entry?: string,
  ) {
    super(reason);
  }
}

// 把 data 解压到 destDir。destDir 必须尚不存在（由本函数创建），失败时整个删除。
export function extractZip(data: Uint8Array, destDir: string, opts: ExtractZipOptions): ZipResult {
  const limits = { ...DEFAULT_ZIP_LIMITS, ...opts.limits };
  const root = resolve(destDir);
  if (existsSync(root)) return { ok: false, code: 'target', reason: `解压目标已存在: ${root}` };

  // 第一遍：只看目录，任何一条不合格就整体拒绝，此时还没有写任何文件。
  const central = readCentralDirectory(data);
  if (typeof central === 'string') return { ok: false, code: 'format', reason: central };
  if (central.length > limits.maxEntries) {
    return { ok: false, code: 'limit', reason: `条目数 ${central.length} 超过上限 ${limits.maxEntries}` };
  }
  const check = (name: string): Abort | undefined => {
    const problem = entryProblem(name, opts.platform);
    return problem ? new Abort('path', `不安全的条目（${problem}）`, name) : undefined;
  };
  const seen = new Set<string>();
  for (const e of central) {
    const bad = check(e.name);
    if (bad) return { ok: false, code: bad.code, reason: bad.message, entry: bad.entry };
    if (e.symlink) return { ok: false, code: 'symlink', reason: '含符号链接条目', entry: e.name };
    const key = segmentsOf(e.name).join('/');
    const folded = opts.platform === 'win32' ? key.toLowerCase() : key;
    if (seen.has(folded)) {
      return { ok: false, code: 'path', reason: '条目重名（或只有大小写不同）', entry: e.name };
    }
    seen.add(folded);
  }
  const allowed = new Set(central.map((e) => e.name));

  // 第二遍：流式解压，按实际字节计数。
  let files = 0;
  let total = 0;
  let entries = 0;
  let failure: Abort | undefined;
  let fd: number | undefined;
  const closeFd = (): void => {
    if (fd !== undefined) {
      closeSync(fd);
      fd = undefined;
    }
  };
  try {
    mkdirSync(root, { recursive: true });
    const unzip = new Unzip();
    unzip.register(UnzipInflate);
    unzip.filenameDecoder = decodeLegacyName; // fflate 只对没有 EFS 标志的名字调用它
    unzip.onfile = (file) => {
      if (failure) return;
      try {
        entries += 1;
        if (entries > limits.maxEntries) throw new Abort('limit', `条目数超过上限 ${limits.maxEntries}`);
        // 本地文件头里的名字必须与目录一致，防止两处不一致绕过检查
        if (!allowed.has(file.name)) throw new Abort('format', '本地文件头与目录不一致', file.name);
        const bad = check(file.name);
        if (bad) throw bad;
        const segments = segmentsOf(file.name);
        const dest = resolve(root, ...segments);
        if (dest !== root && !dest.startsWith(root + sep)) throw new Abort('path', '条目落在解压目标之外', file.name);
        if (/[\\/]$/.test(file.name)) {
          mkdirSync(dest, { recursive: true });
          return;
        }
        mkdirSync(dirname(dest), { recursive: true });
        let size = 0;
        fd = openSync(dest, 'wx');
        files += 1;
        file.ondata = (err, chunk, final) => {
          if (failure) return;
          try {
            if (err) throw new Abort('format', `解压失败: ${err.message}`, file.name);
            size += chunk.length;
            total += chunk.length;
            if (size > limits.maxFileBytes) throw new Abort('limit', `单个文件超过上限 ${limits.maxFileBytes} 字节`, file.name);
            if (total > limits.maxTotalBytes) throw new Abort('limit', `解压总量超过上限 ${limits.maxTotalBytes} 字节`, file.name);
            if (chunk.length > 0) writeSync(fd!, chunk);
            if (final) closeFd();
          } catch (e) {
            failure = e instanceof Abort ? e : new Abort('format', e instanceof Error ? e.message : String(e), file.name);
            file.terminate();
          }
        };
        file.start();
      } catch (e) {
        failure = e instanceof Abort ? e : new Abort('format', e instanceof Error ? e.message : String(e), file.name);
      }
    };
    // 分块推入，出现失败后不再继续解压剩余内容
    const CHUNK = 64 * 1024;
    for (let i = 0; i < data.length && !failure; i += CHUNK) {
      const end = Math.min(i + CHUNK, data.length);
      unzip.push(data.subarray(i, end), end === data.length);
    }
  } catch (e) {
    failure ??= e instanceof Abort ? e : new Abort('format', e instanceof Error ? e.message : String(e));
  } finally {
    closeFd();
  }
  if (!failure && entries !== central.length) failure = new Abort('format', 'ZIP 内容与目录的条目数不一致');
  if (failure) {
    rmSync(root, { recursive: true, force: true });
    return { ok: false, code: failure.code, reason: failure.message, entry: failure.entry };
  }
  return { ok: true, files, bytes: total };
}

// 远程来源（registry-foundation design D3）：解析 GitHub 与 ZIP 地址写法，下载压缩包。
// GitHub 用有官方文档的接口 GET /repos/{owner}/{repo}/zipball/{ref}（302，省略 ref 取默认分支）；
// 核实记录见 verification.md 任务 4.1。只支持公开仓库：不读令牌、不读环境变量、请求不带认证头。
// fetch 由调用方注入（入口传入全局 fetch，测试指向本机服务）。
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const GITHUB_API = 'https://api.github.com';

export type RemoteSource =
  | { kind: 'github'; owner: string; repo: string; ref?: string; subpath: string }
  | { kind: 'zip-url'; url: string }
  | { kind: 'invalid'; reason: string };

const OWNER_REPO = /^[A-Za-z0-9._-]+$/;

function github(owner: string, repoRaw: string, ref: string | undefined, segments: string[], source: string): RemoteSource {
  const repo = repoRaw.replace(/\.git$/, '');
  const bad = (what: string): RemoteSource => ({ kind: 'invalid', reason: `GitHub 来源写法不合法（${what}）: ${source}` });
  if (!owner || !repo || !OWNER_REPO.test(owner) || !OWNER_REPO.test(repo)) return bad('owner/repo');
  if (ref !== undefined && (ref === '' || /\s/.test(ref) || ref.split('/').some((s) => s === '..' || s === ''))) return bad('ref');
  const parts = segments.filter((s) => s !== '');
  if (parts.some((s) => s === '..' || s === '.' || /[\\:]/.test(s))) return bad('子路径');
  const out: RemoteSource = { kind: 'github', owner, repo, subpath: parts.join('/') };
  if (ref !== undefined) out.ref = ref;
  return out;
}

// 不是远程来源（本地路径）时返回 undefined。
export function parseRemoteSource(source: string): RemoteSource | undefined {
  if (source.startsWith('github:')) {
    const body = source.slice('github:'.length);
    const at = body.indexOf('@');
    const path = at >= 0 ? body.slice(0, at) : body;
    const ref = at >= 0 ? body.slice(at + 1) : undefined;
    const [owner = '', repo = '', ...rest] = path.split('/');
    return github(owner, repo, ref, rest, source);
  }
  if (!/^https?:\/\//i.test(source)) return undefined;
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    return { kind: 'invalid', reason: `地址无法解析: ${source}` };
  }
  if (url.hostname.toLowerCase() !== 'github.com') return { kind: 'zip-url', url: source };
  // 用原始路径判断，URL 会把 .. 段折叠掉
  const rawPath = source.replace(/^https?:\/\/[^/]+/i, '').replace(/[?#].*$/, '');
  const segs = rawPath.split('/').filter((s, i, all) => !(s === '' && (i === 0 || i === all.length - 1)));
  const [owner = '', repo = '', marker, ref, ...rest] = segs;
  if (marker === undefined) return github(owner, repo, undefined, [], source);
  if (marker !== 'tree' || ref === undefined) {
    return { kind: 'invalid', reason: `只支持 https://github.com/<owner>/<repo>[/tree/<ref>/<子路径>]: ${source}` };
  }
  // 地址里分不清带斜杠的 ref 与子路径：第一段当作 ref。带斜杠的 ref 请用 github: 写法
  return github(owner, repo, ref, rest, source);
}

export function githubArchiveUrl(src: { owner: string; repo: string; ref?: string }, base: string = GITHUB_API): string {
  const ref = src.ref === undefined ? '' : `/${src.ref.split('/').map(encodeURIComponent).join('/')}`;
  return `${base}/repos/${src.owner}/${src.repo}/zipball${ref}`;
}

export const DOWNLOAD_TIMEOUT_MS = 60_000;
export const DOWNLOAD_MAX_BYTES = 200 * 1024 * 1024;

export interface DownloadOptions {
  fetch: typeof fetch;
  timeoutMs?: number; // 整个下载的时限，缺省 60 秒
  maxBytes?: number; // 响应体上限，缺省 200 MB
}

export type DownloadResult =
  | { ok: true; data: Uint8Array }
  | { ok: false; code: 'unreachable' | 'timeout' | 'too-large'; reason: string };

// 下载到内存。按实际收到的字节计数，不信任 Content-Length；超时与超限都立即中止连接。
export async function downloadArchive(url: string, opts: DownloadOptions): Promise<DownloadResult> {
  const timeoutMs = opts.timeoutMs ?? DOWNLOAD_TIMEOUT_MS;
  const maxBytes = opts.maxBytes ?? DOWNLOAD_MAX_BYTES;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const timeout = (): DownloadResult => ({ ok: false, code: 'timeout', reason: `下载超过 ${Math.round(timeoutMs / 1000)} 秒，已中止: ${url}` });
  try {
    const res = await opts.fetch(url, { redirect: 'follow', signal: controller.signal, headers: { accept: 'application/zip, application/octet-stream, */*' } });
    if (!res.ok) {
      controller.abort();
      return { ok: false, code: 'unreachable', reason: `来源不可达（HTTP ${res.status}）: ${url}` };
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    if (res.body) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          controller.abort();
          return { ok: false, code: 'too-large', reason: `下载内容超过 ${Math.round(maxBytes / 1024 / 1024)} MB，已中止: ${url}` };
        }
        chunks.push(value);
      }
    }
    const data = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      data.set(c, offset);
      offset += c.byteLength;
    }
    return { ok: true, data };
  } catch (e) {
    if (timedOut) return timeout();
    const cause = (e as { cause?: { code?: string; message?: string } }).cause;
    const detail = cause?.code ?? cause?.message ?? (e instanceof Error ? e.message : String(e));
    return { ok: false, code: 'unreachable', reason: `来源不可达（${detail}）: ${url}` };
  } finally {
    clearTimeout(timer);
  }
}

// 仓库压缩包解开后的根：只有一个顶层目录时就是它（名字不作假设），否则是解压目录本身。
export function archiveRoot(extractedDir: string): string {
  const entries = readdirSync(extractedDir);
  if (entries.length !== 1) return extractedDir;
  const only = join(extractedDir, entries[0]);
  return statSync(only).isDirectory() ? only : extractedDir;
}

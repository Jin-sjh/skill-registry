// registry-foundation C3 任务 4.2：GitHub 来源解析与下载（design D3；端点核实见 verification.md 任务 4.1）。
// 下载全部指向本机的测试服务，不访问外网。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GITHUB_API,
  archiveRoot,
  downloadArchive,
  githubArchiveUrl,
  parseRemoteSource,
} from '../src/registry/fetch/github.js';
import { startServer } from './_http.js';
import type { TestServer } from './_http.js';
import { goodZips } from './_zip.js';

let server: TestServer | undefined;
const dirs: string[] = [];
afterEach(async () => {
  await server?.close();
  server = undefined;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('parseRemoteSource', () => {
  it('github: 写法', () => {
    expect(parseRemoteSource('github:owner/repo')).toEqual({ kind: 'github', owner: 'owner', repo: 'repo', subpath: '' });
    expect(parseRemoteSource('github:owner/repo@main')).toEqual({ kind: 'github', owner: 'owner', repo: 'repo', ref: 'main', subpath: '' });
    expect(parseRemoteSource('github:owner/repo/skills/demo@v1.2.0')).toEqual({
      kind: 'github',
      owner: 'owner',
      repo: 'repo',
      ref: 'v1.2.0',
      subpath: 'skills/demo',
    });
    expect(parseRemoteSource('github:my-org/my.repo_x/a')).toMatchObject({ owner: 'my-org', repo: 'my.repo_x', subpath: 'a' });
    // ref 里可以有斜杠
    expect(parseRemoteSource('github:o/r/sub@feature/x')).toMatchObject({ ref: 'feature/x', subpath: 'sub' });
  });

  it('https://github.com 写法', () => {
    expect(parseRemoteSource('https://github.com/owner/repo')).toEqual({ kind: 'github', owner: 'owner', repo: 'repo', subpath: '' });
    expect(parseRemoteSource('https://github.com/owner/repo.git')).toMatchObject({ repo: 'repo' });
    expect(parseRemoteSource('https://github.com/owner/repo/')).toMatchObject({ repo: 'repo', subpath: '' });
    expect(parseRemoteSource('https://github.com/owner/repo/tree/main')).toEqual({ kind: 'github', owner: 'owner', repo: 'repo', ref: 'main', subpath: '' });
    expect(parseRemoteSource('https://github.com/owner/repo/tree/main/skills/demo')).toEqual({
      kind: 'github',
      owner: 'owner',
      repo: 'repo',
      ref: 'main',
      subpath: 'skills/demo',
    });
  });

  it('其他 http(s) 地址当作 ZIP 下载地址', () => {
    expect(parseRemoteSource('https://example.com/a/skills.zip')).toEqual({ kind: 'zip-url', url: 'https://example.com/a/skills.zip' });
    expect(parseRemoteSource('http://127.0.0.1:8080/x.zip')).toEqual({ kind: 'zip-url', url: 'http://127.0.0.1:8080/x.zip' });
  });

  it('本地路径不是远程来源', () => {
    for (const s of ['C:\\skills\\demo', '/home/me/demo', './demo', 'demo.zip', 'github']) {
      expect(parseRemoteSource(s)).toBeUndefined();
    }
  });

  it('写法不合法时给出原因', () => {
    for (const s of [
      'github:owner',
      'github:/repo',
      'github:ow ner/repo',
      'github:owner/repo/../x',
      'github:owner/repo@',
      'https://github.com/owner',
      'https://github.com/owner/repo/blob/main/x',
      'https://github.com/owner/repo/tree/main/../x',
    ]) {
      const r = parseRemoteSource(s);
      expect(r, s).toMatchObject({ kind: 'invalid' });
      expect(r && r.kind === 'invalid' && r.reason).toBeTruthy();
    }
  });
});

describe('githubArchiveUrl', () => {
  it('用有文档的 zipball 接口；未指定 ref 时不带 ref', () => {
    expect(GITHUB_API).toBe('https://api.github.com');
    expect(githubArchiveUrl({ owner: 'o', repo: 'r' })).toBe('https://api.github.com/repos/o/r/zipball');
    expect(githubArchiveUrl({ owner: 'o', repo: 'r', ref: 'main' })).toBe('https://api.github.com/repos/o/r/zipball/main');
    expect(githubArchiveUrl({ owner: 'o', repo: 'r', ref: 'feature/x y' }, 'http://127.0.0.1:1')).toBe(
      'http://127.0.0.1:1/repos/o/r/zipball/feature/x%20y',
    );
  });
});

describe('downloadArchive', () => {
  it('下载成功：返回字节', async () => {
    const zip = goodZips.github('repo', 'main');
    server = await startServer({ '/final.zip': { kind: 'body', body: zip } });
    const r = await downloadArchive(`${server.url}/final.zip`, { fetch });
    expect(r.ok && Buffer.from(r.data).equals(zip)).toBe(true);
  });

  it('404：来源不可达，带状态码', async () => {
    server = await startServer({});
    const r = await downloadArchive(`${server.url}/repos/o/nope/zipball`, { fetch });
    expect(r).toMatchObject({ ok: false, code: 'unreachable' });
    expect(!r.ok && r.reason).toContain('404');
  });

  it('网络失败：来源不可达', async () => {
    server = await startServer({});
    const url = `${server.url}/x.zip`;
    await server.close();
    server = undefined;
    const r = await downloadArchive(url, { fetch });
    expect(r).toMatchObject({ ok: false, code: 'unreachable' });
  });

  it('超时：中止并报告', async () => {
    server = await startServer({ '/hang.zip': { kind: 'hang' } });
    const started = Date.now();
    const r = await downloadArchive(`${server.url}/hang.zip`, { fetch, timeoutMs: 200 });
    expect(r).toMatchObject({ ok: false, code: 'timeout' });
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('响应体超过上限：按实际收到的字节计数，中止', async () => {
    server = await startServer({ '/big.zip': { kind: 'stream', bytes: 5 * 1024 * 1024, chunk: 64 * 1024 } });
    const r = await downloadArchive(`${server.url}/big.zip`, { fetch, maxBytes: 256 * 1024 });
    expect(r).toMatchObject({ ok: false, code: 'too-large' });
  });

  it('请求不带认证头，并要求跟随重定向（zipball 接口返回 302）', async () => {
    let seen: Record<string, string> = {};
    const spy: typeof fetch = async (input, init) => {
      seen = Object.fromEntries(new Headers(init?.headers).entries());
      expect(init?.redirect).toBe('follow');
      return new Response(new Uint8Array([1, 2, 3]));
    };
    const r = await downloadArchive('https://example.invalid/x.zip', { fetch: spy });
    expect(r.ok).toBe(true);
    expect(Object.keys(seen).map((k) => k.toLowerCase())).not.toContain('authorization');
  });
});

describe('archiveRoot', () => {
  function tree(files: string[]): string {
    const d = mkdtempSync(join(tmpdir(), 'sr-gh-'));
    dirs.push(d);
    for (const f of files) {
      const p = join(d, ...f.split('/'));
      mkdirSync(join(p, '..'), { recursive: true });
      writeFileSync(p, 'x');
    }
    return d;
  }

  it('只有一个顶层目录时以它为根，不管它叫什么', () => {
    const d = tree(['owner-repo-abc123/README.md', 'owner-repo-abc123/skills/demo/SKILL.md']);
    expect(archiveRoot(d)).toBe(join(d, 'owner-repo-abc123'));
  });

  it('顶层有多个条目或有文件时，根就是解压目录', () => {
    expect(archiveRoot(tree(['a/x', 'b/y']))).toMatch(/sr-gh-/);
    const d = tree(['a/x', 'top.txt']);
    expect(archiveRoot(d)).toBe(d);
  });
});

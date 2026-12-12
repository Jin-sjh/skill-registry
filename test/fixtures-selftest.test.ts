// registry-foundation C0：测试夹具自检。ZIP 夹具能被 fflate 列出条目且条目与设想一致；本地服务的四种响应可被 fetch 观察到。
import { unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer } from './_http.js';
import type { TestServer } from './_http.js';
import { badZips, goodZips, lyingBomb, tooManyEntries, totalOver } from './_zip.js';

interface Listed {
  name: string;
  originalSize: number;
}

function list(zip: Buffer): Listed[] {
  const out: Listed[] = [];
  unzipSync(new Uint8Array(zip), {
    filter: (f) => {
      out.push({ name: f.name, originalSize: f.originalSize });
      return false;
    },
  });
  return out;
}

describe('ZIP 夹具', () => {
  it('正常夹具解出预期的条目与内容', () => {
    const files = unzipSync(new Uint8Array(goodZips.single()));
    expect(Object.keys(files).sort()).toEqual(['demo/SKILL.md', 'demo/notes.md']);
    expect(Buffer.from(files['demo/SKILL.md']).toString('utf8')).toContain('name: demo');
    expect(list(goodZips.multi()).map((e) => e.name)).toContain('skills/beta/SKILL.md');
    expect(list(goodZips.nested()).map((e) => e.name)).toContain('outer/inner/SKILL.md');
    expect(list(goodZips.withGit()).map((e) => e.name)).toContain('demo/.git/config');
    expect(list(goodZips.withScript()).map((e) => e.name)).toContain('demo/scripts/run.sh');
    expect(list(goodZips.github('repo', 'main')).map((e) => e.name)).toContain('repo-main/skills/demo/SKILL.md');
  });

  it.each(Object.entries(badZips))('恶意夹具 %s 可被列出，含目标条目', (_key, make) => {
    const names = list(make()).map((e) => e.name);
    expect(names.length).toBeGreaterThan(2);
  });

  it('路径类恶意条目按原样写入', () => {
    expect(list(badZips.dotdotBackslash()).map((e) => e.name)).toContain('demo\\..\\..\\outside.txt');
    expect(list(badZips.absolutePosix()).map((e) => e.name)).toContain('/tmp/evil.txt');
    expect(list(badZips.caseDuplicate()).map((e) => e.name)).toEqual(expect.arrayContaining(['demo/Readme.md', 'demo/README.md']));
  });

  it('符号链接条目的外部属性标记为 S_IFLNK', () => {
    const zip = badZips.symlinkEntry();
    // 中央目录里找到该条目，读外部属性的高 16 位
    const name = Buffer.from('demo/link');
    let i = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    let mode = -1;
    while (i >= 0) {
      const len = zip.readUInt16LE(i + 28);
      if (zip.subarray(i + 46, i + 46 + len).equals(name)) mode = zip.readUInt32LE(i + 38) >>> 16;
      i = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), i + 46);
    }
    expect(mode & 0o170000).toBe(0o120000);
  });

  it('压缩炸弹的声明大小小于实际大小', () => {
    const bomb = lyingBomb(2 * 1024 * 1024, 1024);
    expect(bomb.length).toBeLessThan(64 * 1024);
    const entry = list(bomb).find((e) => e.name === 'demo/blob.bin')!;
    expect(entry.originalSize).toBe(1024);
  });

  it('条目数与总量夹具', () => {
    expect(list(tooManyEntries(5001)).length).toBe(5001);
    const total = list(totalOver(3, 1024)).filter((e) => e.name.startsWith('demo/part'));
    expect(total.map((e) => e.originalSize)).toEqual([1024, 1024, 1024]);
  });
});

describe('本地 HTTP 服务', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer({
      '/ok.zip': { kind: 'body', body: goodZips.single() },
      '/missing': { kind: 'status', status: 404 },
      '/hang': { kind: 'hang' },
      '/big': { kind: 'stream', bytes: 8 * 1024 * 1024, chunk: 64 * 1024 },
    });
  });
  afterAll(async () => server.close());

  it('返回内容', async () => {
    const r = await fetch(`${server.url}/ok.zip`);
    expect(r.status).toBe(200);
    expect(Buffer.from(await r.arrayBuffer()).equals(goodZips.single())).toBe(true);
  });

  it('404', async () => {
    expect((await fetch(`${server.url}/missing`)).status).toBe(404);
  });

  it('不回应时由调用方超时中止', async () => {
    await expect(fetch(`${server.url}/hang`, { signal: AbortSignal.timeout(200) })).rejects.toThrow();
  });

  it('超大响应体不带长度，可在读取中途中止', async () => {
    const r = await fetch(`${server.url}/big`);
    expect(r.headers.get('content-length')).toBeNull();
    const reader = r.body!.getReader();
    let seen = 0;
    while (seen < 1024 * 1024) {
      const { value, done } = await reader.read();
      if (done) break;
      seen += value.length;
    }
    await reader.cancel();
    expect(seen).toBeGreaterThanOrEqual(1024 * 1024);
  });
});

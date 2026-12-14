// scene-model 任务 6.2、6.3：scene export / scene import（design D9，规格 scene-management“场景导出不含密钥”“场景导入”）。
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { portableDef } from '../src/scenes/portable.js';
import { parse } from 'smol-toml';
import { afterAll, describe, expect, it } from 'vitest';
import { updateSources } from '../src/registry/sources.js';
import { buildContext } from '../src/sdk/context.js';
import { registryDirOf } from '../src/service/context.js';
import { updateWorkbench } from '../src/scenes/store.js';
import { readWorkbench, workbenchPath } from '../src/scenes/workbench.js';
import { cli } from './_cli.js';
import { buildFixture, sandboxEnv } from './fixtures/scene-legacy/build.js';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

export function setup() {
  const home = mkdtempSync(join(tmpdir(), 'port-'));
  dirs.push(home);
  buildFixture('multi-diff', home);
  const run = (...args: string[]) => cli(args, { home, cwd: home, env: sandboxEnv(home, 'claude-code') });
  expect(run('migrate', '--apply').code).toBe(0);
  updateWorkbench(workbenchPath(home), (w) => {
    w.mcp.search = { name: 'search', type: 'stdio', command: 'npx', args: ['-y', 'mcp-search', '--api-key=abc', '--verbose'], env: { API_KEY: 'abc' } };
    w.mcp.docs = { name: 'docs', type: 'remote', url: 'https://d.example/mcp?token=xyz&lang=en', headers: { Authorization: 'Bearer abc' }, server_name: 'docs-srv' };
    w.scenes.work = { skills: ['demo-alpha', 'demo-beta@1.0.0'], mcp: ['search', 'docs'], model: { tier: 'pro' }, extra: {} };
  });
  const ctx = buildContext({ agent: 'claude-code', home, env: sandboxEnv(home) });
  updateSources(registryDirOf(ctx), (cur) => [
    ...cur,
    { name: 'demo-alpha', version: '1.0.0', kind: 'github', location: 'acme/skills', ref: 'v1', subpath: 'alpha', hash: 'h', installedAt: '2026-12-01T00:00:00.000Z' },
  ]);
  const json = (...args: string[]) => JSON.parse(run(...args, '--json').out).data;
  const tree = (): Record<string, string> => {
    const out: Record<string, string> = {};
    const walk = (d: string): void => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else out[relative(home, p)] = readFileSync(p, 'base64');
      }
    };
    walk(home);
    return out;
  };
  return { home, run, json, ctx, tree, wb: () => readWorkbench(workbenchPath(home))! };
}

describe('scene export', () => {
  it('格式、技能加来源、模型只写档位，不含覆盖与项目信息', () => {
    const t = setup();
    const out = join(t.home, 'work.scene.toml');
    const r = t.json('scene', 'export', 'work', '--out', out);
    expect(r.status).toBe('ok');
    const doc = parse(readFileSync(out, 'utf8')) as any;
    expect(doc.format).toBe('skills-scene/1');
    expect(doc.name).toBe('work');
    expect(doc.skills).toEqual([
      { name: 'demo-alpha', version: '1.0.0', source: { kind: 'github', location: 'acme/skills', ref: 'v1', subpath: 'alpha' } },
      { name: 'demo-beta', range: '1.0.0', version: '1.0.0', source: 'unknown' },
    ]);
    expect(doc.model).toEqual({ tier: 'pro' });
    expect(Object.keys(doc).sort()).toEqual(['format', 'mcp', 'model', 'name', 'skills']);
    expect(readFileSync(out, 'utf8')).not.toContain('claude-code');
  });

  it('env 与 headers 的值清空、只留键名', () => {
    const t = setup();
    const text = t.run('scene', 'export', 'work').out;
    const doc = parse(text) as any;
    expect(doc.mcp.search.env).toEqual({ API_KEY: '' });
    expect(doc.mcp.docs.headers).toEqual({ Authorization: '' });
    expect(doc.mcp.docs.server_name).toBe('docs-srv');
    expect(text).not.toContain('abc');
  });

  it('args 与 URL 查询串中的疑似密钥替换为 <redacted> 并告警', () => {
    const t = setup();
    const r = t.json('scene', 'export', 'work');
    const doc = parse(r.text) as any;
    expect(doc.mcp.search.args).toEqual(['-y', 'mcp-search', '--api-key=<redacted>', '--verbose']);
    expect(doc.mcp.docs.url).toBe('https://d.example/mcp?token=<redacted>&lang=en');
    expect(r.text).not.toContain('xyz');
    expect(r.redacted).toEqual([
      { mcp: 'search', field: 'args', item: '--api-key=' },
      { mcp: 'docs', field: 'url', item: 'token' },
    ]);
    expect(t.run('scene', 'export', 'work').err).toContain('--allow-secrets');
  });

  it('--allow-secrets 原样导出参数与地址（env、headers 的值仍清空）', () => {
    const t = setup();
    const doc = parse(t.json('scene', 'export', 'work', '--allow-secrets').text) as any;
    expect(doc.mcp.search.args).toContain('--api-key=abc');
    expect(doc.mcp.docs.url).toBe('https://d.example/mcp?token=xyz&lang=en');
    expect(doc.mcp.search.env).toEqual({ API_KEY: '' });
  });

  it('导出不写任何配置；场景不存在时报错', () => {
    const t = setup();
    const before = t.tree();
    t.run('scene', 'export', 'work');
    expect(t.tree()).toEqual(before);
    expect(t.json('scene', 'export', 'nope').status).toBe('scene-missing');
    expect(existsSync(join(t.home, 'nope'))).toBe(false);
    void writeFileSync;
  });
});

describe('scene import', () => {
  const exported = (t: ReturnType<typeof setup>, ...extra: string[]) => {
    const out = join(t.home, 'work.scene.toml');
    t.run('scene', 'export', 'work', '--out', out, ...extra);
    return out;
  };

  it('默认预览，零写入；--apply 才写', () => {
    const t = setup();
    const file = exported(t);
    const before = t.tree();
    const r = t.json('scene', 'import', file, '--as', 'copy');
    expect(r.status).toBe('ok');
    expect(r.applied).toBe(false);
    expect(t.tree()).toEqual(before);
    expect(t.run('scene', 'import', file, '--as', 'copy').out).toContain('--apply');
    expect(t.json('scene', 'import', file, '--as', 'copy', '--apply').applied).toBe(true);
    expect(t.wb().scenes.copy).toBeDefined();
  });

  it('格式不合法：报错不写', () => {
    const t = setup();
    const bad = join(t.home, 'bad.toml');
    for (const text of ['format = [', 'format = "other/1"\nname = "x"\n', 'format = "skills-scene/1"\n', 'format = "skills-scene/1"\nname = "x"\n[mcp.a]\ntype = "weird"\n']) {
      writeFileSync(bad, text);
      const before = t.tree();
      const r = t.json('scene', 'import', bad, '--apply');
      expect(r.status).toBe('invalid-file');
      expect(t.tree()).toEqual(before);
    }
    expect(t.json('scene', 'import', join(t.home, 'missing.toml')).status).toBe('invalid-file');
  });

  it('同名场景已存在：要求 --as', () => {
    const t = setup();
    const file = exported(t);
    const r = t.json('scene', 'import', file, '--apply');
    expect(r.status).toBe('scene-exists');
    expect(t.run('scene', 'import', file, '--apply').err).toContain('--as');
  });

  it('缺失技能：列出并给安装提示，不安装', () => {
    const t = setup();
    const file = join(t.home, 'g.toml');
    writeFileSync(
      file,
      [
        'format = "skills-scene/1"',
        'name = "g"',
        '[[skills]]',
        'name = "ghost"',
        'version = "1.0.0"',
        'source = { kind = "github", location = "acme/x", subpath = "ghost" }',
        '[[skills]]',
        'name = "nosrc"',
        'source = "unknown"',
        '[[skills]]',
        'name = "demo-alpha"',
        'version = "1.0.0"',
        'source = "unknown"',
        '',
      ].join('\n'),
    );
    const regBefore = readdirSync(registryDirOf(t.ctx)).sort();
    const r = t.json('scene', 'import', file, '--apply');
    expect(r.missing).toEqual([
      { name: 'ghost', version: '1.0.0', hint: 'skills install github:acme/x --skill ghost' },
      { name: 'nosrc', hint: 'skills install <来源> --skill nosrc' },
    ]);
    expect(readdirSync(registryDirOf(t.ctx)).sort()).toEqual(regBefore);
    expect(t.wb().scenes.g.skills).toEqual(['ghost', 'nosrc', 'demo-alpha']);
    expect(t.run('scene', 'import', file, '--as', 'g2').out).toContain('skills install github:acme/x --skill ghost');
  });

  it('MCP：同名同内容（按导出形式比较）复用；不同则改库名、保留 server_name，并提示补填', () => {
    const t = setup();
    const file = exported(t);
    expect(t.json('scene', 'import', file, '--as', 'same').mcp).toEqual([
      { name: 'search', server: 'search', action: 'reused' },
      { name: 'docs', server: 'docs-srv', action: 'reused' },
    ]);
    updateWorkbench(workbenchPath(t.home), (w) => {
      w.mcp.search.command = 'uvx';
      w.mcp.docs.url = 'https://other.example/mcp';
    });
    const r = t.json('scene', 'import', file, '--as', 'diff', '--apply');
    expect(r.mcp).toEqual([
      { name: 'search@import', server: 'search', action: 'renamed' },
      { name: 'docs@import', server: 'docs-srv', action: 'renamed' },
    ]);
    const wb = t.wb();
    expect(wb.mcp['search@import']).toMatchObject({ server_name: 'search', command: 'npx', env: { API_KEY: '' } });
    expect(wb.mcp['docs@import'].server_name).toBe('docs-srv');
    expect(wb.scenes.diff.mcp).toEqual(['search@import', 'docs@import']);
    expect(r.refill).toEqual([
      { mcp: 'search@import', items: ['env API_KEY', 'args --api-key='] },
      { mcp: 'docs@import', items: ['headers Authorization', 'url token'] },
    ]);
    expect(t.run('scene', 'import', file, '--as', 'diff2').out).toContain('补填');
  });

  it('导出后导入往返：技能、MCP 名单与模型档位相同', () => {
    const t = setup();
    const file = exported(t);
    // 同一台机器上以新名字导入
    t.run('scene', 'import', file, '--as', 'copy', '--apply');
    const wb = t.wb();
    expect(wb.scenes.copy.skills).toEqual(wb.scenes.work.skills);
    expect(wb.scenes.copy.mcp).toEqual(wb.scenes.work.mcp);
    expect(wb.scenes.copy.model).toEqual(wb.scenes.work.model);
    // 另一台机器（定义库为空）：删除后导入
    const h2 = mkdtempSync(join(tmpdir(), 'port-'));
    dirs.push(h2);
    buildFixture('multi-diff', h2);
    const run2 = (...a: string[]) => cli(a, { home: h2, cwd: h2, env: sandboxEnv(h2, 'claude-code') });
    expect(run2('migrate', '--apply').code).toBe(0);
    expect(JSON.parse(run2('scene', 'import', file, '--as', 'work2', '--apply', '--json').out).data.status).toBe('ok');
    const wb2 = readWorkbench(workbenchPath(h2))!;
    expect(wb2.scenes.work2.skills).toEqual(wb.scenes.work.skills);
    expect(wb2.scenes.work2.mcp).toEqual(wb.scenes.work.mcp);
    expect(wb2.scenes.work2.model).toEqual({ tier: 'pro' });
  });

  // scene-model 任务 7.8：未迁移时自动迁移；应急开关 SKILLS_NO_MIGRATE=1 时返回 migration-required
  it('未迁移且 SKILLS_NO_MIGRATE=1 时 --apply 返回 migration-required，不写', () => {
    const t = setup();
    const file = exported(t);
    const h2 = mkdtempSync(join(tmpdir(), 'port-'));
    dirs.push(h2);
    buildFixture('multi-diff', h2);
    const r = cli(['scene', 'import', file, '--as', 'fresh', '--apply', '--json'], { home: h2, cwd: h2, env: { ...sandboxEnv(h2, 'claude-code'), SKILLS_NO_MIGRATE: '1' } });
    expect(JSON.parse(r.out).data.status).toBe('migration-required');
    expect(existsSync(workbenchPath(h2))).toBe(false);
  });
});

describe('脱敏的写法覆盖（审查意见 5）', () => {
  const def = (args: string[], url?: string) => ({ name: 'm', type: url ? 'remote' : 'stdio', command: 'docker', args, url }) as any;
  it('args：无前导 - 的 KEY=值、分开的 --api-key 值、Bearer 头、令牌前缀', () => {
    const d = portableDef(
      def(['run', '-e', 'GITHUB_TOKEN=ghp_abc12345', '-e', 'API_KEY=zzz', '--api-key', 'sk-1', '--header=Authorization: Bearer xyz', 'ghp_abcdefghijkl', '--verbose', 'image']),
      false,
    );
    expect(d.args).toEqual(['run', '-e', 'GITHUB_TOKEN=<redacted>', '-e', 'API_KEY=<redacted>', '--api-key', '<redacted>', '--header=Authorization: Bearer <redacted>', '<redacted>', '--verbose', 'image']);
  });
  it('args：不含敏感词的普通参数不动', () => {
    expect(portableDef(def(['-y', 'pkg', '--port=8080', 'NAME=demo', '--lang', 'en']), false).args).toEqual(['-y', 'pkg', '--port=8080', 'NAME=demo', '--lang', 'en']);
  });
  it('url：userinfo、路径令牌、名字里没有 key/token 的查询参数', () => {
    const d = portableDef(def([], 'https://u:pw@h.example.com/mcp/AbC123dEf456GhI789jKl012?sig=abc&auth=Z&lang=en&code=1'), false);
    expect(d.url).toBe('https://<redacted>@h.example.com/mcp/<redacted>?sig=<redacted>&auth=<redacted>&lang=en&code=1');
  });
  it('--allow-secrets：全部原样', () => {
    const a = ['-e', 'API_KEY=zzz', '--api-key', 'sk-1'];
    expect(portableDef(def(a, 'https://u:pw@h/x?sig=abc'), true).args).toEqual(a);
    expect(portableDef(def(a, 'https://u:pw@h/x?sig=abc'), true).url).toBe('https://u:pw@h/x?sig=abc');
  });
});

// scene-model 任务 5.3：Codex config.toml 的区段编辑器（design D8）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { describe, expect, it } from 'vitest';
import { codexServerNames, editCodexToml, verifySemantic, verifyTextual } from '../src/projection/codex-toml.js';
import type { MCPDefinition } from '../src/types.js';

const fx = (n: string) => readFileSync(join(__dirname, 'fixtures', 'codex-toml', n), 'utf8').replace(/\r\n/g, '\n');
const search: MCPDefinition = { name: 'search', type: 'stdio', command: 'npx', args: ['-y', 'mcp-search@2'], env: { TOKEN: 'x"y' } };
const remote: MCPDefinition = { name: 'gh@corp', type: 'remote', url: 'https://x/mcp', headers: { Authorization: 'Bearer t' }, description: '不写' };

function ok(r: { ok: boolean; text?: string; reason?: string }): string {
  if (!r.ok) throw new Error(`应成功：${r.reason}`);
  return r.text!;
}

describe('定位与替换受管区段', () => {
  it('多行字符串内以 [ 开头的行不是表头；受管表及其子表被替换；紧贴下一个表头的用户注释保留', () => {
    const old = fx('multiline-string.toml');
    const out = ok(editCodexToml(old, { remove: ['search'], add: [search] }));
    const doc = parse(out) as any;
    expect(doc.notes.text).toContain('[mcp_servers.fake]');
    expect(doc.mcp_servers.search).toEqual({ command: 'npx', args: ['-y', 'mcp-search@2'], env: { TOKEN: 'x"y' } });
    expect(doc.mcp_servers.mine).toEqual({ command: 'mine' });
    expect(out).toContain('# 用户的注释：属于下面的表\n[mcp_servers.mine]');
    expect(out).toContain('model = "gpt-5" # 主模型'); // 未要求改模型
    expect(out.match(/\[mcp_servers\.search/g)).toHaveLength(1);
  });

  it('跨行数组、数组表、带引号与空格的表头、行尾注释', () => {
    const old = fx('arrays.toml');
    const out = ok(editCodexToml(old, { remove: ['search', 'my server'], add: [] }));
    const doc = parse(out) as any;
    expect(doc.model_providers).toEqual(['a', [1, 2]]);
    expect(doc.profiles_list).toEqual([{ name: 'x' }]);
    expect(doc.mcp_servers ?? {}).toEqual({});
    expect(out).not.toContain('# 行尾注释');
  });

  it('受管表前的用户注释与表之后的内容不受影响', () => {
    const old = '# 头注释\n[a]\nx = 1\n\n# 关于 search\n[mcp_servers.search]\ncommand = "old"\n# 尾注释\n\n[b]\ny = 2\n';
    const out = ok(editCodexToml(old, { remove: ['search'], add: [] }));
    expect(out).toBe('# 头注释\n[a]\nx = 1\n\n# 关于 search\n# 尾注释\n\n[b]\ny = 2\n');
  });

  it('新表追加在文件末尾，名字含 @ 时加引号；remote 写 url 与 http_headers，不写 description', () => {
    const out = ok(editCodexToml('[a]\nx = 1', { remove: [], add: [remote] }));
    expect(out).toContain('[mcp_servers."gh@corp"]');
    expect((parse(out) as any).mcp_servers['gh@corp']).toEqual({ url: 'https://x/mcp', http_headers: { Authorization: 'Bearer t' } });
    expect(out.startsWith('[a]\nx = 1\n')).toBe(true);
  });
});

describe('换行符与 BOM', () => {
  it('CRLF 沿用', () => {
    const old = 'model = "a"\r\n\r\n[mcp_servers.search]\r\ncommand = "x"\r\n';
    const out = ok(editCodexToml(old, { remove: ['search'], add: [search], model: 'b' }));
    expect(out.replace(/\r\n/g, '')).not.toContain('\n');
    expect((parse(out) as any).model).toBe('b');
  });

  it('BOM 保留', () => {
    const out = ok(editCodexToml('﻿[a]\nx = 1\n', { remove: [], add: [search] }));
    expect(out.startsWith('﻿[a]')).toBe(true);
    expect(out.indexOf('﻿', 1)).toBe(-1);
  });
});

describe('顶层 model', () => {
  it('替换已有的顶层 model 行，不动表里的 model', () => {
    const out = ok(editCodexToml(fx('profile.toml'), { remove: [], add: [], model: 'o3' }));
    const doc = parse(out) as any;
    expect(doc.model).toBe('o3');
    expect(doc.profiles.fast.model).toBe('gpt-5-mini');
    expect(out.match(/^model = /gm)).toHaveLength(2);
  });

  it('没有时插入在第一个表头之前', () => {
    const out = ok(editCodexToml('approval = "x"\n\n[a]\nmodel = "inner"\n', { remove: [], add: [], model: 'o3' }));
    expect(out).toBe('approval = "x"\nmodel = "o3"\n\n[a]\nmodel = "inner"\n');
  });

  it('空文件与不存在的文件（空字符串）', () => {
    expect(ok(editCodexToml('', { remove: [], add: [], model: 'o3' }))).toBe('model = "o3"\n');
    const out = ok(editCodexToml('', { remove: [], add: [search], model: 'o3' }));
    expect((parse(out) as any)).toMatchObject({ model: 'o3', mcp_servers: { search: { command: 'npx' } } });
  });
});

describe('拒绝处理的写法', () => {
  for (const f of ['inline-table.toml', 'dotted-key.toml', 'dotted-in-table.toml', 'array-table.toml']) {
    it(`${f}：报 projection-unsafe 并提示改成标准表`, () => {
      const r = editCodexToml(fx(f), { remove: ['search'], add: [search] });
      expect(r.ok).toBe(false);
      expect(r.reason).toContain('标准表');
    });
  }

  it('同名条目只在另一个名字上用内联写法时不影响', () => {
    const out = ok(editCodexToml('[mcp_servers]\nother = { command = "o" }\n', { remove: [], add: [search] }));
    expect((parse(out) as any).mcp_servers.other).toEqual({ command: 'o' });
  });

  it('现有文件无法解析时拒绝', () => {
    expect(editCodexToml('a = [\n', { remove: [], add: [search] }).ok).toBe(false);
  });
});

describe('两层校验', () => {
  it('文本级：受管区段以外的字节被改动时判为失败', () => {
    const old = '[a]\nx = 1\n\n[mcp_servers.search]\ncommand = "o"\n';
    const edit = { remove: ['search'], add: [search] };
    const good = ok(editCodexToml(old, edit));
    expect(verifyTextual(old, good, edit)).toBe(true);
    expect(verifyTextual(old, good.replace('x = 1', 'x =  1'), edit)).toBe(false);
  });

  it('语义级：非受管的值不同时判为失败', () => {
    const old = '[a]\nx = 1\n';
    const edit = { remove: [], add: [search], model: 'o3' };
    const good = ok(editCodexToml(old, edit));
    expect(verifySemantic(old, good, edit)).toBe(true);
    expect(verifySemantic(old, good.replace('x = 1', 'x = 2'), edit)).toBe(false);
  });
});

describe('codexServerNames', () => {
  it('列出 mcp_servers 下的全部名字（含内联写法）', () => {
    expect(codexServerNames(fx('multiline-string.toml')).sort()).toEqual(['mine', 'search']);
    expect(codexServerNames(fx('inline-table.toml'))).toEqual(['search']);
    expect(codexServerNames('')).toEqual([]);
  });
});

describe('受管表里有用户加的内容（审查意见 4）', () => {
  it('子表 [mcp_servers.x.tools.y] 与额外键：拒绝改写，文本不变', () => {
    for (const extra of ['\n[mcp_servers.search.tools.x]\napproval = "always"\n', 'startup_timeout_sec = 30\n']) {
      const old = `[mcp_servers.search]\ncommand = "npx"\n${extra}`;
      const r = editCodexToml(old, { remove: ['search'], add: [search] });
      expect(r.ok).toBe(false);
      expect((r as { reason: string }).reason).toContain('不管理');
      const r2 = editCodexToml(old, { remove: ['search'], add: [] });
      expect(r2.ok).toBe(false);
    }
  });

  it('只有本工具生成的键（command、args、env、url、http_headers）时照常改写', () => {
    const old = '[mcp_servers.search]\ncommand = "npx"\nargs = ["a"]\n[mcp_servers.search.env]\nK = "v"\n';
    ok(editCodexToml(old, { remove: ['search'], add: [search] }));
  });
});

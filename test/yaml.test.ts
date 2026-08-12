import { describe, expect, it } from 'vitest';
import { parseFrontmatter } from '../src/yaml.js';

describe('parseFrontmatter', () => {
  it('解析基本字段', () => {
    const fm = parseFrontmatter(
      ['---', 'name: foo', 'description: "沉淀知识"', 'agent_created: true', '---'].join('\n'),
    );
    expect(fm.name).toBe('foo');
    expect(fm.description).toBe('沉淀知识');
    expect(fm.agent_created).toBe(true);
  });

  it('解析数组与版本', () => {
    const fm = parseFrontmatter(
      ['---', 'name: bar', 'version: 1.0.0', 'depends_on: [web-to-wiki-ingest, docx-to-wiki-ingest@1]', '---'].join('\n'),
    );
    expect(fm.version).toBe('1.0.0');
    expect(fm.depends_on).toEqual(['web-to-wiki-ingest', 'docx-to-wiki-ingest@1']);
  });

  it('无 frontmatter 返回空对象', () => {
    expect(parseFrontmatter('# 没有 frontmatter')).toEqual({});
  });
});

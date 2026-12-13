// scene-model 任务 2.1：TOML 输出与转义（I-002）。所有手写的 TOML 都经这几个函数，输出必须能被 smol-toml 读回同样的值。
import { parse } from 'smol-toml';
import { describe, expect, it } from 'vitest';
import { tomlArray, tomlHeader, tomlInline, tomlKey, tomlString, tomlValue } from '../src/scenes/toml.js';

const roundTrip = (line: string): Record<string, any> => parse(line) as Record<string, any>;

describe('tomlString', () => {
  it.each(['plain', 'C:\\Users\\a', 'say "hi"', 'a\nb', 'tab\there', 'cr\r', 'bell\u0007', 'del\u007f', '中文 名字', ''])('%j 能原样读回', (v) => {
    expect(roundTrip(`x = ${tomlString(v)}`).x).toBe(v);
  });
  it('普通字符串不加任何转义', () => {
    expect(tomlString('demo-alpha')).toBe('"demo-alpha"');
  });
});

describe('tomlKey', () => {
  it('裸键原样输出', () => {
    expect(tomlKey('demo_alpha-1')).toBe('demo_alpha-1');
  });
  it.each(['写作', 'a b', 'a.b', 'a"b', 'a\\b', ''])('%j 加引号并能读回', (k) => {
    expect(Object.keys(roundTrip(`${tomlKey(k)} = 1`))).toEqual([k]);
  });
});

describe('tomlArray 与 tomlInline', () => {
  it('数组元素逐个转义', () => {
    const items = ['a', 'b"c', 'd\\e'];
    expect(roundTrip(`x = ${tomlArray(items)}`).x).toEqual(items);
    expect(tomlArray(['a', 'b'])).toBe('["a", "b"]');
    expect(tomlArray([])).toBe('[]');
  });
  it('内联表的键与值都转义', () => {
    const map = { API_KEY: 'v"1', 'needs space': 'C:\\x' };
    expect(roundTrip(`x = ${tomlInline(map)}`).x).toEqual(map);
    expect(tomlInline({ A: 'b' })).toBe('{ A = "b" }');
  });
});

describe('tomlHeader', () => {
  it('普通名字与改动前相同', () => {
    expect(tomlHeader(['scenes', 'work'])).toBe('[scenes.work]');
    expect(tomlHeader(['mcp'], true)).toBe('[[mcp]]');
  });
  it('场景名含中文、点、引号时加引号并能读回', () => {
    for (const name of ['写作', 'a.b', 'x"y', 'p\\q']) {
      const doc = roundTrip(`${tomlHeader(['scenes', name])}\nglobal = []`);
      expect(Object.keys(doc.scenes)).toEqual([name]);
    }
  });
});

describe('tomlValue', () => {
  it('嵌套的数组与表能原样读回', () => {
    const v = { files: ['AGENTS.md', 'a"b'], opts: { on: true, n: 3, deep: { k: 'C:\\x' } }, empty: {} };
    expect(roundTrip(`x = ${tomlValue(v)}`).x).toEqual(v);
  });
});

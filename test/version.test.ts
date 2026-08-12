import { describe, expect, it } from 'vitest';
import { cmpVer, parseDep, satisfies } from '../src/version.js';

describe('version', () => {
  it('cmpVer 比较', () => {
    expect(cmpVer('1.0.0', '1.0.0')).toBe(0);
    expect(cmpVer('1.2.0', '1.0.0')).toBeGreaterThan(0);
    expect(cmpVer('0.9.0', '1.0.0')).toBeLessThan(0);
  });

  it('satisfies 范围', () => {
    expect(satisfies('1.2.3', '*')).toBe(true);
    expect(satisfies('1.2.3', '1.2.3')).toBe(true);
    expect(satisfies('1.2.4', '1.2.3')).toBe(false);
    expect(satisfies('1.5.0', '^1.2')).toBe(true);
    expect(satisfies('2.0.0', '^1.2')).toBe(false);
    expect(satisfies('1.2.9', '~1.2')).toBe(true);
    expect(satisfies('1.3.0', '~1.2')).toBe(false);
  });

  it('parseDep', () => {
    expect(parseDep('foo')).toEqual({ name: 'foo', range: '*' });
    expect(parseDep('foo@1.2')).toEqual({ name: 'foo', range: '1.2' });
    expect(parseDep('foo@^1')).toEqual({ name: 'foo', range: '^1' });
  });
});

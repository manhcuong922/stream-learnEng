import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { parseCsv, stringifyCsv } from './csv.js';

describe('parseCsv', () => {
  test('parses header + rows into objects, strips BOM and trims', () => {
    expect(parseCsv('﻿en,vi,level\r\nhot, nóng ,1\n')).toEqual([{ en: 'hot', vi: 'nóng', level: '1' }]);
  });

  test('handles quoted fields with commas, quotes and newlines', () => {
    const text = 'en,vi\nfragile,"mong manh, dễ vỡ"\nquote,"nói ""xin chào"""\nmulti,"dòng 1\ndòng 2"\n';

    expect(parseCsv(text)).toEqual([
      { en: 'fragile', vi: 'mong manh, dễ vỡ' },
      { en: 'quote', vi: 'nói "xin chào"' },
      { en: 'multi', vi: 'dòng 1\ndòng 2' },
    ]);
  });

  test('auto-detects ";" delimiter (Excel with Vietnamese regional settings)', () => {
    expect(parseCsv('en;vi;level\nfragile;mong manh, dễ vỡ;3\n')).toEqual([{ en: 'fragile', vi: 'mong manh, dễ vỡ', level: '3' }]);
  });

  test('auto-detects tab delimiter', () => {
    expect(parseCsv('en\tvi\nhot\tnóng\n')).toEqual([{ en: 'hot', vi: 'nóng' }]);
  });

  test('skips blank lines and fills missing trailing cells with empty string', () => {
    expect(parseCsv('en,vi,alt\n\nhot,nóng\n\n')).toEqual([{ en: 'hot', vi: 'nóng', alt: '' }]);
  });

  test('throws on an unterminated quote', () => {
    expect(() => parseCsv('en,vi\nhot,"nóng\n')).toThrow(/quote/i);
  });
});

describe('stringifyCsv', () => {
  test('writes BOM, header and quotes only when needed', () => {
    const text = stringifyCsv(['en', 'vi'], [{ en: 'fragile', vi: 'mong manh, dễ vỡ' }, { en: 'hot', vi: 'nóng' }]);

    expect(text).toBe('﻿en,vi\r\nfragile,"mong manh, dễ vỡ"\r\nhot,nóng\r\n');
  });

  test('property: stringify → parse round-trips any text', () => {
    fc.assert(
      fc.property(fc.array(fc.record({ a: fc.string(), b: fc.string() }), { maxLength: 20 }), (rows) => {
        const trimmed = rows.map((r) => ({ a: r.a.trim(), b: r.b.trim() }));
        const nonBlank = trimmed.filter((r) => r.a !== '' || r.b !== '');
        expect(parseCsv(stringifyCsv(['a', 'b'], trimmed))).toEqual(nonBlank);
      }),
    );
  });
});

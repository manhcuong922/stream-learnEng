import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { buildCefrIndex, type CefrEntry } from './cefr.js';
import { parseCsv } from './csv.js';
import { convertWordsCsv } from './wordsCsv.js';

const cefr: ReadonlyMap<string, CefrEntry> = new Map([
  ['abandon', { level: 1, pos: ['verb'] }],
  ['genuine', { level: 2, pos: ['adjective'] }],
  ['candid', { level: 3, pos: ['adjective'] }],
  ['tacit', { level: 4, pos: ['adjective'] }],
]);

const row = (en: string, vi: string, level: string, pos = 'a', alt = '') => ({ en, vi, level, pos, alt });

describe('convertWordsCsv', () => {
  test('converts rows, sorts by level then word and maps pos names', () => {
    const result = convertWordsCsv(
      [row('tacit', 'ngầm hiểu', '4'), row('abandon', 'từ bỏ', '1', 'v'), row('genuine', 'chân thật', '2'), row('candid', 'thẳng thắn', '3')],
      cefr,
      1,
    );

    expect(result.errors).toEqual([]);
    expect(result.file.words.map((w) => `${w.level}:${w.en}:${w.pos}`)).toEqual([
      '1:abandon:verb',
      '2:genuine:adjective',
      '3:candid:adjective',
      '4:tacit:adjective',
    ]);
    expect(result.counts).toEqual({ 1: 1, 2: 1, 3: 1, 4: 1 });
    expect(result.file.source).toMatch(/CEFR-J/);
  });

  test('accepts alt answers separated by | or ;', () => {
    const result = convertWordsCsv([row('candid', 'thẳng thắn', '3', 'a', 'frankx|blunty')], cefr, 0);

    expect(result.file.words[0]?.alt).toEqual(['frankx', 'blunty']);
    expect(result.errors).toEqual([]);
  });

  test.each([
    ['level differs from CEFR', row('abandon', 'từ bỏ', '2', 'v'), /CEFR ghi B1 nhưng file ghi B2/],
    ['word not in CEFR list', row('hello', 'xin chào', '1', 'n'), /không có trong danh sách CEFR/],
    ['missing Vietnamese', row('abandon', '', '1', 'v'), /thiếu nghĩa/],
    ['bad level', row('abandon', 'từ bỏ', '5', 'v'), /level phải là 1–4/],
    ['bad pos', row('abandon', 'từ bỏ', '1', 'x'), /pos phải là/],
    ['not a–z', row('ice cream', 'kem', '1', 'n'), /chỉ được chữ a–z/],
    ['vi gives away the answer', row('candid', 'candid, thẳng thắn', '3'), /chứa luôn đáp án/],
  ])('reports %s with the line number', (_name, input, message) => {
    const { errors } = convertWordsCsv([input], cefr, 0);

    expect(errors.join('\n')).toMatch(message);
    expect(errors.join('\n')).toMatch(/dòng 2/);
  });

  test('reports two words sharing the same Vietnamese meaning', () => {
    const { errors } = convertWordsCsv([row('candid', 'thẳng thắn', '3'), row('tacit', 'Thẳng thắn', '4')], cefr, 0);

    expect(errors.join('\n')).toMatch(/dòng 3 "tacit": trùng nghĩa/);
  });

  test('reports levels below the minimum count', () => {
    const { errors } = convertWordsCsv([row('abandon', 'từ bỏ', '1', 'v')], cefr, 1);

    expect(errors).toEqual(expect.arrayContaining(['B2 chỉ có 0 từ (cần ≥ 1)']));
  });
});

describe('bundled word list', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const sources = [
    ...parseCsv(read('../data/sources/cefrj-vocabulary-profile-1.5.csv')),
    ...parseCsv(read('../data/sources/octanove-vocabulary-profile-c1c2-1.0.csv')),
  ].map((r) => ({ headword: r.headword ?? '', pos: r.pos ?? '', CEFR: r.CEFR ?? '' }));

  test('words.csv is valid against CEFR data with ≥ 100 words per level', () => {
    const result = convertWordsCsv(parseCsv(read('../data/words.csv')), buildCefrIndex(sources), 100);

    expect(result.errors).toEqual([]);
  });

  test('words.json is in sync with words.csv (run npm run words:build after editing the CSV)', () => {
    const result = convertWordsCsv(parseCsv(read('../data/words.csv')), buildCefrIndex(sources), 0);

    expect(JSON.parse(read('../data/words.json'))).toEqual(result.file);
  });
});

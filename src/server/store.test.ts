import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { parseGameConfig } from '../shared/config.js';
import { JsonFileWriter, SnapshotSchema, loadJsonFile } from './store.js';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'stream-tiktok-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('loadJsonFile', () => {
  test('returns missing when the file does not exist', async () => {
    expect(await loadJsonFile(join(dir, 'nope.json'), parseGameConfig)).toEqual({ kind: 'missing' });
  });

  test('parses a valid file', async () => {
    const path = join(dir, 'config.json');
    await writeFile(path, JSON.stringify({ roundSeconds: 20 }));

    const result = await loadJsonFile(path, parseGameConfig);

    expect(result).toMatchObject({ kind: 'ok', value: { roundSeconds: 20, resultSeconds: 6 } });
  });

  test.each([
    ['broken JSON', '{ roundSeconds: '],
    ['invalid value', JSON.stringify({ roundSeconds: -1 })],
  ])('moves a %s file aside instead of crashing', async (_name, content) => {
    const path = join(dir, 'config.json');
    await writeFile(path, content);

    const result = await loadJsonFile(path, parseGameConfig, 42);

    expect(result).toMatchObject({ kind: 'invalid', movedTo: `${path}.corrupt-42` });
    expect(existsSync(path)).toBe(false);
    expect(await readFile(`${path}.corrupt-42`, 'utf8')).toBe(content);
  });

  test('validates snapshots with SnapshotSchema', async () => {
    const path = join(dir, 'state.json');
    await writeFile(path, JSON.stringify({ season: 0 }));

    expect((await loadJsonFile(path, (x) => SnapshotSchema.parse(x))).kind).toBe('invalid');
  });
});

describe('JsonFileWriter', () => {
  test('writes sequentially; the last write wins and no temp file is left', async () => {
    const path = join(dir, 'sub', 'state.json');
    const writer = new JsonFileWriter(path);

    void writer.write({ n: 1 });
    void writer.write({ n: 2 });
    await writer.write({ n: 3 });

    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ n: 3 });
    expect(existsSync(`${path}.tmp`)).toBe(false);
  });

  test('reports errors without rejecting later writes', async () => {
    const errors: unknown[] = [];
    const writer = new JsonFileWriter(join(dir, 'x.json'), (e) => errors.push(e));

    await writer.write({ big: 10n });
    await writer.write({ ok: true });

    expect(errors).toHaveLength(1);
    expect(JSON.parse(await readFile(join(dir, 'x.json'), 'utf8'))).toEqual({ ok: true });
  });
});

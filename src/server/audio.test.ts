import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { AudioView } from '../shared/audio.js';
import { AudioService } from './audio.js';

const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.from([36, 0, 0, 0]), Buffer.from('WAVEfmt '), Buffer.alloc(32)]);
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64)]);

let dir: string;
let service: AudioService;
let views: AudioView[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'audio-'));
  service = await AudioService.load({ dir: join(dir, 'audio'), configPath: join(dir, 'audio-config.json') });
  views = [];
  service.subscribe((v) => views.push(v));
});
afterEach(async () => {
  await service.flush();
  await rm(dir, { recursive: true, force: true });
});

describe('AudioService', () => {
  test('starts with defaults and no files', () => {
    expect(service.view().files).toEqual([]);
    expect(service.view().config.music.source).toBe('off');
  });

  test('upload stores a valid file under a safe id and broadcasts', async () => {
    const result = await service.upload('Nhạc Chill.mp3', MP3);

    expect(result).toMatchObject({ ok: true, file: { id: expect.stringMatching(/^nhac-chill-[0-9a-f]{6}\.mp3$/), size: MP3.length } });
    const id = result.ok ? result.file.id : '';
    expect(existsSync(service.filePath(id)!)).toBe(true);
    expect(views.at(-1)?.files.map((f) => f.id)).toEqual([id]);
  });

  test('the real type wins over the file name', async () => {
    const result = await service.upload('sound.mp3', WAV);

    expect(result.ok && result.file.id.endsWith('.wav')).toBe(true);
  });

  test.each([
    ['not audio', Buffer.from('MZ fake exe'), 415],
    ['empty', Buffer.alloc(0), 415],
  ])('rejects %s', async (_name, data, status) => {
    expect(await service.upload('x.mp3', data)).toMatchObject({ ok: false, status });
    expect(service.view().files).toEqual([]);
  });

  test('update applies immediately, persists and broadcasts', async () => {
    const up = await service.upload('a.mp3', MP3);
    const id = up.ok ? up.file.id : '';

    const result = await service.update({ music: { source: 'files', files: [id] }, sfx: { correct: { mode: 'custom', file: id } }, volume: { music: 20 } });

    expect(result).toEqual({ ok: true });
    expect(views.at(-1)?.config.music.files).toEqual([id]);
    await service.flush();
    expect(JSON.parse(await readFile(join(dir, 'audio-config.json'), 'utf8')).volume.music).toBe(20);
  });

  test('update rejects references to files that do not exist', async () => {
    expect(await service.update({ sfx: { gift: { mode: 'custom', file: 'ghost-000000.mp3' } } })).toMatchObject({ ok: false, error: expect.stringMatching(/ghost/) });
    expect(await service.update({ volume: { master: 999 } })).toMatchObject({ ok: false });
  });

  test('remove deletes the file and drops every reference to it', async () => {
    const up = await service.upload('a.mp3', MP3);
    const id = up.ok ? up.file.id : '';
    await service.update({ music: { source: 'files', files: [id] }, sfx: { gift: { mode: 'custom', file: id } } });

    expect(await service.remove(id)).toEqual({ ok: true });

    expect(existsSync(join(dir, 'audio', id))).toBe(false);
    expect(service.view().config.music.files).toEqual([]);
    expect(service.view().config.sfx.gift).toEqual({ mode: 'default', file: null });
  });

  test('remove/filePath refuse ids that are not plain asset names', async () => {
    expect(service.filePath('../audio-config.json')).toBeNull();
    expect(await service.remove('../../x.mp3')).toMatchObject({ ok: false, status: 404 });
  });

  test('reload keeps config and files; drops references to files deleted outside the app', async () => {
    const a = await service.upload('a.mp3', MP3);
    const b = await service.upload('b.wav', WAV);
    const idA = a.ok ? a.file.id : '';
    const idB = b.ok ? b.file.id : '';
    await service.update({ music: { source: 'files', files: [idA, idB] } });
    await service.flush();
    await rm(join(dir, 'audio', idB));

    const reloaded = await AudioService.load({ dir: join(dir, 'audio'), configPath: join(dir, 'audio-config.json') });

    expect(reloaded.view().files.map((f) => f.id)).toEqual([idA]);
    expect(reloaded.view().config.music.files).toEqual([idA]);
    await reloaded.flush();
  });

  test('a corrupt config file falls back to defaults', async () => {
    await writeFile(join(dir, 'bad.json'), '{oops');

    const s = await AudioService.load({ dir: join(dir, 'audio2'), configPath: join(dir, 'bad.json') });

    expect(s.view().config.music.source).toBe('off');
    await s.flush();
  });
});

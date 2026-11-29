import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import { seededRng } from '../game/rng.js';
import type { AudioView } from '../shared/audio.js';
import { parseGameConfig } from '../shared/config.js';
import type { ServerMessage } from '../shared/protocol.js';
import { AudioService } from './audio.js';
import { startAppServer, type AppServer } from './http.js';
import { GameRunner } from './runner.js';

const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(256)]);
const ADMIN = { 'x-admin': '1', origin: 'http://localhost:3000' };

let dir: string;
let server: AppServer;
let audio: AudioService;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'audio-http-'));
  audio = await AudioService.load({ dir: join(dir, 'audio'), configPath: join(dir, 'audio.json') });
  const runner = new GameRunner({
    config: parseGameConfig({}),
    words: { 1: [{ id: 'hot', en: 'hot', alt: [], vi: 'nóng', level: 1 }], 2: [], 3: [], 4: [] },
    rng: seededRng(1),
    now: Date.now,
  });
  server = await startAppServer({ runner, audio, webDir: 'web', port: 0 });
});
afterEach(async () => {
  await server.close();
  await audio.flush();
  await rm(dir, { recursive: true, force: true });
});

const upload = (body: Buffer, headers: Record<string, string> = ADMIN, name = 'nhạc nền.mp3') =>
  fetch(`${server.url}/api/audio/files?name=${encodeURIComponent(name)}`, { method: 'POST', headers, body });

describe('audio HTTP', () => {
  test('upload → list → play → delete', async () => {
    const res = await upload(MP3);
    expect(res.status).toBe(201);
    const file = (await res.json()) as { id: string };
    expect(file.id).toMatch(/^nhac-nen-[0-9a-f]{6}\.mp3$/);

    const view = (await (await fetch(`${server.url}/api/audio`)).json()) as AudioView;
    expect(view.files.map((f) => f.id)).toEqual([file.id]);

    const media = await fetch(`${server.url}/media/${file.id}`);
    expect(media.status).toBe(200);
    expect(media.headers.get('content-type')).toBe('audio/mpeg');
    expect(Buffer.from(await media.arrayBuffer())).toEqual(MP3);

    const del = await fetch(`${server.url}/api/audio/files/${file.id}`, { method: 'DELETE', headers: ADMIN });
    expect(del.status).toBe(200);
    expect((await fetch(`${server.url}/media/${file.id}`)).status).toBe(404);
  });

  test.each([
    ['missing X-Admin header', { origin: 'http://localhost:3000' }],
    ['foreign origin', { 'x-admin': '1', origin: 'https://evil.example.com' }],
  ])('rejects upload with %s (CSRF protection)', async (_name, headers) => {
    expect((await upload(MP3, headers)).status).toBe(403);
    expect(audio.view().files).toEqual([]);
  });

  test('rejects delete without admin header', async () => {
    const file = (await (await upload(MP3)).json()) as { id: string };

    expect((await fetch(`${server.url}/api/audio/files/${file.id}`, { method: 'DELETE' })).status).toBe(403);
  });

  test('rejects a non-audio file renamed to .mp3', async () => {
    const res = await upload(Buffer.from('MZ this is an exe'), ADMIN, 'virus.mp3');

    expect(res.status).toBe(415);
  });

  test('rejects files over 20MB', async () => {
    const res = await upload(Buffer.concat([Buffer.from('ID3'), Buffer.alloc(20 * 1024 * 1024)]));

    expect(res.status).toBe(413);
    expect(audio.view().files).toEqual([]);
  });

  test.each(['/media/..%2faudio.json', '/media/%2e%2e%2f%2e%2e%2fpackage.json', '/media/nope-000000.mp3'])('does not serve %s', async (path) => {
    expect((await fetch(`${server.url}${path}`)).status).toBe(404);
  });
});

describe('audio over WebSocket', () => {
  test('client gets the audio view on connect and after setAudio', async () => {
    const ws = new WebSocket(`${server.url.replace('http', 'ws')}/ws`, { origin: 'http://localhost' });
    const messages: ServerMessage[] = [];
    ws.on('message', (d) => messages.push(JSON.parse(d.toString()) as ServerMessage));
    await new Promise((r) => ws.once('open', r));
    await expect.poll(() => messages.some((m) => m.type === 'audio')).toBe(true);

    ws.send(JSON.stringify({ type: 'setAudio', patch: { volume: { music: 12 } } }));
    await expect.poll(() => messages.filter((m) => m.type === 'audio').at(-1)).toMatchObject({ audio: { config: { volume: { music: 12 } } } });

    ws.send(JSON.stringify({ type: 'setAudio', patch: { volume: { music: 500 } } }));
    await expect.poll(() => messages.some((m) => m.type === 'error' && /âm thanh/.test(m.message))).toBe(true);
    ws.close();
  });
});
